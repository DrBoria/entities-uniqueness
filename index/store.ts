"use strict";

// THE INDEX IS DATA, AND THIS FILE IS ALL OF THE SQL. Nothing here knows what a
// pair MEANS: a row is a row, and the pipeline that decides what to store lives in
// `workflow.ts`. The reason is the owner's rule for `@md-code/utils`: the shared
// module is lodash — stateless helpers — and a tool's tables, DDL and column names
// belong to the tool. `utils/node/sqlite` gives the connection, the version gate,
// the transaction and the statement cache; the schema below is ours.
//
// WHY THESE SEVEN TABLES. The build has to answer five questions between two runs:
//
//   manifest   — which files does the rule own, and which of them changed?
//   facts      — what was extracted from each file, so an unchanged file is not
//                parsed again (the parse is the expensive half of a build).
//   eu_signs   — what each entity can be BLOCKED on, so the pairs to compare are
//                joined out of an index instead of a full cross product.
//   eu_pairs   — the pair, its verdict and the evidence, per build.
//   eu_findings— the same verdicts as the RULE reports them (line, column,
//                severity), because the ESLint side must not re-decide anything.
//   eu_groups  — the pairs folded into groups of duplicates: several entities that
//                duplicate each other, with their canonical member, if any.
//   meta       — is the build running, how far did it get, what did it see.
//
// ONE FILE, NO SEPARATE LOG: every write goes through the caller's transaction, so
// a build that dies leaves the previous ready state intact and, at worst, stale
// markers it will redo. `state` is the only thing a reader checks first.

import { rmSync } from "node:fs";
import * as path from "node:path";

import { ensureDir } from "@md-code/utils/fs";
import { closeQuiet, databaseExists, ensureSchema, insertMany, openSqlite, stmt, tx, userVersion } from "@md-code/utils/index";
import type { SqliteHandle } from "@md-code/utils/index";
import type { DatabaseSync } from "node:sqlite";
import type { Progress } from "@md-code/utils/chain";
import { buildGraph } from "@md-code/utils/import-graph";
import type { ImportName, ResolvedEdge } from "@md-code/utils/import-graph";
import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { IMPORTS_VERSION, STATE_COLD, isIndexState } from "@md-code/entities-uniqueness/constants";
import type { IndexState } from "@md-code/entities-uniqueness/constants";
import type { ScopeEntry } from "@md-code/entities-uniqueness/scope/rules";

/** The connection the whole file takes first: `node:sqlite`'s handle. */
type Db = DatabaseSync;

/** A finding row plus the pair it came from — the two ends, both root-relative ids. */
export type FindingRecord = FindingRow & { pairA?: string; pairB?: string };

/** One pair as the build judged it. `signals` is the decision's evidence, as JSON. */
export type PairRecord = {
	a: string;
	b: string;
	filter: string;
	signals: string;
	confidence: number;
	tier: string;
	reason: string;
	/** What the pair IS (`duplicate` | `duplicatedPart`), so a row keeps its kind. */
	kind: string | null;
};

/**
 * The schema version this build writes; see `ensureSchema`. Bumped to 6 when the
 * stored verdict started carrying the shared imported types it was compared
 * without: a row an older build wrote cannot be read back as that decision, so
 * `discardForeign` deletes the file instead of migrating it.
 */
const VERSION = 6;

// The row shapes this tool stores — the columns of the tables whose DDL is
// below.

/** One entity a key was seen on, and how often — the rows behind a duplicate check. */
export type SignRow = { key: string; entity: string; count: number };

/** One reported location: what was found where, and how loudly. */
export type FindingRow = {
	path: string;
	line: number;
	column: number;
	endLine: number;
	endColumn: number;
	severity: 1 | 2;
	rule: string;
	message: string;
	/** What the pair IS (`duplicate` | `partial`), so a row keeps its kind. */
	kind?: string | null;
	pairId?: string;
};

/** One file's stored facts: its stamp plus the opaque blob a reader decodes. */
export type FactRow = { path: string; mtimeMs: number; size: number; fingerprint: string; blob: string };

// WITHOUT ROWID where the primary key IS the table: a fact is one row per file, a
// sign is one row per (file, entity, key), and none of them are ever addressed by
// a rowid. `eu_pairs` keeps its rowid — the report iterates it whole.
const DDL = `
CREATE TABLE IF NOT EXISTS manifest (
	path TEXT PRIMARY KEY,
	mtime_ms INTEGER NOT NULL,
	size INTEGER NOT NULL,
	stale INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS facts (
	path TEXT PRIMARY KEY,
	mtime_ms INTEGER NOT NULL,
	size INTEGER NOT NULL,
	fingerprint TEXT NOT NULL,
	blob TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS eu_signs (
	path TEXT NOT NULL,
	key TEXT NOT NULL,
	entity TEXT NOT NULL,
	count INTEGER NOT NULL,
	PRIMARY KEY (path, key, entity)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS eu_signs_by_key ON eu_signs (key);
CREATE TABLE IF NOT EXISTS eu_pairs (
	a TEXT,
	b TEXT,
	filter TEXT,
	signals TEXT,
	confidence REAL,
	tier TEXT,
	reason TEXT,
	kind TEXT,
	PRIMARY KEY (a, b)
);
CREATE TABLE IF NOT EXISTS eu_findings (
	id INTEGER PRIMARY KEY,
	path TEXT,
	line INTEGER,
	"column" INTEGER,
	end_line INTEGER,
	end_column INTEGER,
	severity INTEGER,
	rule TEXT,
	kind TEXT,
	message TEXT,
	pair_a TEXT,
	pair_b TEXT
);
CREATE INDEX IF NOT EXISTS eu_findings_by_file ON eu_findings (path);
CREATE TABLE IF NOT EXISTS eu_groups (
	id TEXT PRIMARY KEY,
	members TEXT NOT NULL,
	canonical TEXT,
	pairs TEXT NOT NULL,
	suggestion TEXT
);
CREATE TABLE IF NOT EXISTS meta (
	key TEXT PRIMARY KEY,
	value TEXT
);
`;

/**
 * An index written by another schema is DISCARDED, not migrated: every table in
 * it is a cache of a build, and `ensureSchema` can only replay the DDL — an old
 * `eu_signs` would survive a rename as a table nobody reads. `0` is a file
 * that never got a version, which is as foreign as a lower one.
 */
const discardForeign = (file: string): void => {
	if (!databaseExists(file)) return;
	const probe = openSqlite({ file });
	const version = userVersion(probe.db);
	closeQuiet(probe);
	if (version === VERSION) return;
	for (const suffix of ["", "-wal", "-shm"]) rmSync(`${file}${suffix}`, { force: true });
};

/** Open (and create) the index. The parent directory is ours to make. */
const open = (file: string): SqliteHandle => {
	ensureDir(path.dirname(file));
	discardForeign(file);
	const handle = openSqlite({ file });
	ensureSchema(handle.db, { version: VERSION, ddl: DDL });

	return handle;
};

/** One `meta` value, or null when the key was never written. */
const getMeta = (db: Db, key: string): string | null => {
	const row = stmt(db, "SELECT value FROM meta WHERE key = ?").get(key);

	return row ? String(row.value) : null;
};

const setMeta = (db: Db, key: string, value: string): void => {
	stmt(db, "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(key, value);
};

/** The state a reader sees: a word the writer stored, or COLD for anything else
 * (a fresh file, a word from an older build — nothing to answer from either way). */
const getState = (db: Db): IndexState | typeof STATE_COLD => {
	const raw = getMeta(db, "state");

	return raw !== null && isIndexState(raw) ? raw : STATE_COLD;
};
const setState = (db: Db, state: IndexState): void => setMeta(db, "state", state);
const setHeartbeat = (db: Db, ms: number): void => setMeta(db, "heartbeat", String(ms));

const setProgress = (db: Db, progress: Progress): void =>
	setMeta(db, "progress", JSON.stringify({ done: progress.done, total: progress.total, stage: progress.stage }));

const getProgress = (db: Db): Progress | null => {
	const raw = getMeta(db, "progress");
	if (!raw) return null;
	try {
		const value = JSON.parse(raw);

		return { stage: String(value.stage), done: Number(value.done), total: Number(value.total) };
	} catch {
		return null;
	}
};

/** Forget a file completely: the walk no longer sees it, so nothing may remember it. */
const forget = (db: Db, path_: string): void => {
	stmt(db, "DELETE FROM manifest WHERE path = ?").run(path_);
	stmt(db, "DELETE FROM facts WHERE path = ?").run(path_);
	stmt(db, "DELETE FROM eu_signs WHERE path = ?").run(path_);
};

/**
 * Compare the walk's list with the manifest and say what to do: parse the added
 * ones, re-parse the stale ones, forget the removed ones. One transaction, because
 * a half-updated manifest is a build that thinks it knows a file it does not.
 */
const diffManifest = (db: Db, entries: ScopeEntry[]): { added: string[]; stale: string[]; removed: string[] } => {
	const added: string[] = [];
	const stale: string[] = [];
	const removed: string[] = [];
	const known = new Map<string, { mtime: number; size: number; stale: number }>();
	for (const row of stmt(db, "SELECT path, mtime_ms, size, stale FROM manifest ORDER BY path").all())
		known.set(String(row.path), { mtime: Number(row.mtime_ms), size: Number(row.size), stale: Number(row.stale) });
	const seen = new Set<string>();
	tx(db, () => {
		for (const entry of entries) {
			seen.add(entry.path);
			const prev = known.get(entry.path);
			if (prev === undefined) {
				added.push(entry.path);
				stmt(db, "INSERT INTO manifest (path, mtime_ms, size, stale) VALUES (?, ?, ?, 1)").run(
					entry.path,
					Math.round(entry.mtimeMs),
					entry.size,
				);
				continue;
			}
			// An unchanged file that is still marked stale was queued by a build that
			// died: the marker is the work list, not a guess about mtime.
			if (prev.stale === 1 || prev.mtime !== Math.round(entry.mtimeMs) || prev.size !== entry.size) {
				stale.push(entry.path);
				stmt(db, "UPDATE manifest SET mtime_ms = ?, size = ?, stale = 1 WHERE path = ?").run(
					Math.round(entry.mtimeMs),
					entry.size,
					entry.path,
				);
			}
		}
		for (const path_ of known.keys()) {
			if (seen.has(path_)) continue;
			removed.push(path_);
			forget(db, path_);
		}
	});

	return { added, stale, removed };
};

/** Is there work the manifest knows about? The cheap question `ensure` asks first. */
const hasStale = (db: Db): boolean => stmt(db, "SELECT 1 AS one FROM manifest WHERE stale = 1 LIMIT 1").get() !== undefined;

const clearStale = (db: Db, paths: string[]): void => {
	for (const path_ of paths) stmt(db, "UPDATE manifest SET stale = 0 WHERE path = ?").run(path_);
};

/** Mark EVERY manifest row stale: the index was written under another record
 *  shape, so no stored fact may be reused. `stale = 1` is exactly what
 *  `diffManifest` reads as "re-parse", so the next build parses every file even
 *  though none of them changed. The blobs stay until they are replaced. */
const markAllStale = (db: Db): number => Number(stmt(db, "UPDATE manifest SET stale = 1").run().changes);

const factValues = (row: FactRow) => [row.path, Math.round(row.mtimeMs), row.size, row.fingerprint, row.blob];

const putFacts = (db: Db, rows: FactRow[]): void => {
	insertMany(
		db,
		"INSERT OR REPLACE INTO facts (path, mtime_ms, size, fingerprint, blob) VALUES (?, ?, ?, ?, ?)",
		rows.map(factValues),
	);
};

const FACT_COLUMNS = "path, mtime_ms, size, fingerprint, blob";

const rowOfFact = (row: Record<string, unknown>): FactRow => ({
	path: String(row.path),
	mtimeMs: Number(row.mtime_ms),
	size: Number(row.size),
	fingerprint: String(row.fingerprint),
	blob: String(row.blob),
});

/** The facts of the named files. `IN (…)` is chunked — `batch` rows per statement,
 * because SQLite's parameter cap is real. */
const factsOf = (db: Db, paths: string[], batch: number = DEFAULTS.queryBatch): FactRow[] => {
	const rows: FactRow[] = [];
	for (let from = 0; from < paths.length; from += batch) {
		const slice = paths.slice(from, from + batch);
		const marks = slice.map(() => "?").join(", ");
		const sql = `SELECT ${FACT_COLUMNS} FROM facts WHERE path IN (${marks}) ORDER BY path`;
		for (const row of stmt(db, sql).all(...slice)) rows.push(rowOfFact(row));
	}

	return rows;
};

/** Every fact, in path order — the sign and compare phases need the whole corpus. */
const allFacts = (db: Db): FactRow[] =>
	stmt(db, `SELECT ${FACT_COLUMNS} FROM facts ORDER BY path`)
		.all()
		.map(rowOfFact);

/** Drop the extracted facts of the named files; the manifest rows go with them. */
const dropFacts = (db: Db, paths: string[]): void => {
	tx(db, () => {
		for (const path_ of paths) forget(db, path_);
	});
};

/** Replace one file's signs. The caller owns the transaction. */
const writeSigns = (db: Db, path_: string, rows: SignRow[]): void => {
	stmt(db, "DELETE FROM eu_signs WHERE path = ?").run(path_);
	insertMany(
		db,
		"INSERT OR REPLACE INTO eu_signs (path, key, entity, count) VALUES (?, ?, ?, ?)",
		rows.map((row) => [path_, row.key, row.entity, row.count]),
	);
};

/** Which files hold an entity carrying any of these sign keys. */
const signsOf = (db: Db, keys: string[], batch: number = DEFAULTS.queryBatch): string[] => {
	const paths = new Set<string>();
	for (let from = 0; from < keys.length; from += batch) {
		const slice = keys.slice(from, from + batch);
		const marks = slice.map(() => "?").join(", ");
		for (const row of stmt(db, `SELECT DISTINCT path FROM eu_signs WHERE key IN (${marks}) ORDER BY path`).all(...slice))
			paths.add(String(row.path));
	}

	return [...paths];
};

/**
 * The rows of the named sign keys — the join the compare phase is built on: every
 * entity that carries one of these signs, with its multiplicity.
 */
const signRows = (db: Db, keys: string[], batch: number = DEFAULTS.queryBatch): SignRow[] => {
	const rows: SignRow[] = [];
	for (let from = 0; from < keys.length; from += batch) {
		const slice = keys.slice(from, from + batch);
		const marks = slice.map(() => "?").join(", ");
		for (const row of stmt(db, `SELECT key, entity, count FROM eu_signs WHERE key IN (${marks}) ORDER BY key, entity`).all(...slice))
			rows.push({ key: String(row.key), entity: String(row.entity), count: Number(row.count) });
	}

	return rows;
};

/** Every path the manifest knows. A file with no entities still owns sign rows. */
const pathsOf = (db: Db): string[] =>
	stmt(db, "SELECT path FROM manifest ORDER BY path")
		.all()
		.map((row) => String(row.path));

/** Every sign key in the corpus — the compare phase asks for them by the batch. */
const allSignKeys = (db: Db): string[] =>
	stmt(db, "SELECT DISTINCT key FROM eu_signs ORDER BY key").all().map((row) => String(row.key));

/** The stored entities of the named files, as the build wrote them. */
const entitiesOf = (db: Db, paths: string[]): { path: string; entities: unknown[] }[] =>
	factsOf(db, paths).map((fact) => ({ path: fact.path, entities: JSON.parse(fact.blob) }));

const putPairs = (db: Db, rows: PairRecord[]): void => {
	insertMany(
		db,
		"INSERT OR REPLACE INTO eu_pairs (a, b, filter, signals, confidence, tier, reason, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		rows.map((row) => [row.a, row.b, row.filter, row.signals, row.confidence, row.tier, row.reason, row.kind]),
	);
};

const clearPairs = (db: Db): void => {
	db.exec("DELETE FROM eu_pairs");
};

/** Every judged pair, strongest first — the report folds these into groups. */
const pairsOf = (db: Db): PairRecord[] =>
	stmt(db, "SELECT a, b, filter, signals, confidence, tier, reason, kind FROM eu_pairs ORDER BY confidence DESC, a, b")
		.all()
		.map((row) => ({
			a: String(row.a),
			b: String(row.b),
			filter: String(row.filter ?? ""),
			signals: String(row.signals ?? "{}"),
			confidence: Number(row.confidence ?? 0),
			tier: String(row.tier ?? ""),
			reason: String(row.reason ?? ""),
			kind: row.kind === null || row.kind === undefined ? null : String(row.kind),
		}));

/** One stored group of duplicates: the members and the pairs as JSON. */
export type GroupRecord = {
	id: string;
	members: string;
	canonical: string | null;
	pairs: string;
	suggestion: string | null;
};

const putGroups = (db: Db, rows: GroupRecord[]): void => {
	insertMany(
		db,
		"INSERT OR REPLACE INTO eu_groups (id, members, canonical, pairs, suggestion) VALUES (?, ?, ?, ?, ?)",
		rows.map((row) => [row.id, row.members, row.canonical, row.pairs, row.suggestion]),
	);
};

const clearGroups = (db: Db): void => {
	db.exec("DELETE FROM eu_groups");
};

/** The groups of the last build, in the order the report wrote them. */
const groupsOf = (db: Db): GroupRecord[] =>
	stmt(db, "SELECT id, members, canonical, pairs, suggestion FROM eu_groups ORDER BY length(id), id")
		.all()
		.map((row) => ({
			id: String(row.id),
			members: String(row.members),
			canonical: row.canonical === null ? null : String(row.canonical),
			pairs: String(row.pairs),
			suggestion: row.suggestion === null ? null : String(row.suggestion),
		}));

const putFindings = (db: Db, rows: FindingRecord[]): void => {
	insertMany(
		db,
		'INSERT OR REPLACE INTO eu_findings (path, line, "column", end_line, end_column, severity, rule, kind, message, pair_a, pair_b) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
		rows.map((row) => [
			row.path,
			row.line,
			row.column,
			row.endLine,
			row.endColumn,
			row.severity,
			row.rule,
			row.kind ?? null,
			row.message,
			row.pairA ?? null,
			row.pairB ?? null,
		]),
	);
};

/** The findings of one file, in the order the rule reports them. */
const findingsFor = (db: Db, path_: string): FindingRow[] =>
	stmt(db, 'SELECT line, "column", end_line, end_column, severity, rule, kind, message FROM eu_findings WHERE path = ? ORDER BY line, "column", message')
		.all(path_)
		.map((row) => ({
			path: path_,
			line: Number(row.line),
			column: Number(row.column),
			endLine: Number(row.end_line),
			endColumn: Number(row.end_column),
			severity: Number(row.severity) === 2 ? 2 : 1,
			rule: String(row.rule),
			kind: row.kind === null || row.kind === undefined ? null : String(row.kind),
			message: String(row.message),
		}));

const clearFindings = (db: Db): void => {
	db.exec("DELETE FROM eu_findings");
};

// ── imports.sqlite ─────────────────────────────────────────────────────────
// A SECOND FILE IN THE SAME DIRECTORY, AND ONE CONTRACT FOR FOUR TOOLS. cu, uu,
// fa and eu all ask the same question — what does this file import, what imports
// it, which files may be parsed together, in what order — so the table shape is
// written down once, here, and each tool reads the others' file instead of
// building a Program of its own to learn the same thing.
//
//   imports  one row per (file, specifier): where it landed, how, and the names it
//            carried. The graph's edges, and nothing derived from them.
//   tree     one row per file: its component, its depth (0 for a leaf), both
//            directions of its edges as JSON, and the stat a rebuild compares.
//   meta     the build protocol, in the same words as the eu index (`state`,
//            `heartbeat`, `files`, `builtAt`, `fingerprint`), so a reader checks
//            `state = 'ready'` here exactly as it does there.
//
// `IMPORTS_VERSION` (constants.ts) is this schema's version, kept in
// `user_version`: bump it when a column changes, not when a row does.
const IMPORTS_DDL = `
CREATE TABLE IF NOT EXISTS imports (
	path TEXT NOT NULL,
	spec TEXT NOT NULL,
	resolved TEXT,
	kind TEXT NOT NULL,
	names TEXT NOT NULL,
	PRIMARY KEY (path, spec)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS tree (
	path TEXT PRIMARY KEY,
	component TEXT NOT NULL,
	depth INTEGER NOT NULL,
	imports TEXT NOT NULL,
	imported_by TEXT NOT NULL,
	mtime_ms INTEGER NOT NULL,
	size INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (
	key TEXT PRIMARY KEY,
	value TEXT
);
`;

/** One file as the import pass leaves it: its stat and its resolved edges. */
type SyncEntry = { path: string; mtimeMs: number; size: number; edges: ResolvedEdge[] };

/** An edge as `imports` keeps it; `names` is the JSON of `ImportName[]`. */
type EdgeRecord = { path: string; spec: string; resolved: string | null; kind: string; names: ImportName[] };

/**
 * One island as the normalizer wants it: the files of the component, leaves first,
 * each with the depth the parse needs to decide where a portion may be cut.
 */
type ComponentGroup = { id: string; files: { path: string; depth: number }[] };

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Open (and create) the graph of the same index directory. */
const openImports = (file: string): SqliteHandle => {
	ensureDir(path.dirname(file));
	const handle = openSqlite({ file });
	ensureSchema(handle.db, { version: IMPORTS_VERSION, ddl: IMPORTS_DDL });

	return handle;
};

/**
 * The edges of every file, one row per specifier. Two statements may name the same
 * specifier (`import type {A}` and `import {b}`) and the key is (path, spec), so
 * they merge: a value edge wins the kind, and the names add up.
 */
const putEdges = (db: Db, entries: readonly SyncEntry[]): void => {
	const rows: (string | null)[][] = [];
	for (const entry of entries) {
		const bySpec = new Map<string, { resolved: string | null; kind: string; names: ImportName[] }>();
		for (const edge of entry.edges) {
			const seen = bySpec.get(edge.spec) ?? { resolved: null, kind: edge.kind, names: [] };
			if (seen.resolved === null) seen.resolved = edge.resolved;
			if (seen.kind === "type") seen.kind = edge.kind;
			seen.names.push(...edge.names);
			bySpec.set(edge.spec, seen);
		}
		for (const [spec, edge] of bySpec) rows.push([entry.path, spec, edge.resolved, edge.kind, JSON.stringify(edge.names)]);
	}
	insertMany(db, "INSERT OR REPLACE INTO imports (path, spec, resolved, kind, names) VALUES (?, ?, ?, ?, ?)", rows, DEFAULTS.queryBatch);
};

/** The stored edges of one file, by specifier. */
const edgesOf = (db: Db, path_: string): EdgeRecord[] =>
	stmt(db, "SELECT path, spec, resolved, kind, names FROM imports WHERE path = ? ORDER BY spec")
		.all(path_)
		.map((row) => ({
			path: String(row.path),
			spec: String(row.spec),
			resolved: row.resolved === null ? null : String(row.resolved),
			kind: String(row.kind),
			names: JSON.parse(String(row.names)) as ImportName[],
		}));

/** The files that import `path_` — the reverse edge, as the build stored it. */
const importersOf = (db: Db, path_: string): string[] => {
	const row = stmt(db, "SELECT imported_by FROM tree WHERE path = ?").get(path_);

	return row === undefined ? [] : (JSON.parse(String(row.imported_by)) as string[]);
};

/** Where each of the named files sits, for whoever has to choose an order. */
const positionsOf = (db: Db, paths: readonly string[]): Map<string, { component: string; depth: number }> => {
	const wanted = new Set(paths);
	const found = new Map<string, { component: string; depth: number }>();
	for (const row of stmt(db, "SELECT path, component, depth FROM tree").all()) {
		const path_ = String(row.path);
		if (wanted.has(path_)) found.set(path_, { component: String(row.component), depth: Number(row.depth) });
	}

	return found;
};

/** The named files in the one order that parses: leaves first, ties by path. */
const orderOf = (db: Db, paths: readonly string[]): string[] => {
	const found = positionsOf(db, paths);

	return [...paths].sort((a, b) => (found.get(a)?.depth ?? 0) - (found.get(b)?.depth ?? 0) || byName(a, b));
};

/**
 * The named files grouped by component, each group already in `orderOf` order and
 * the groups sorted by their first file: the unit the normalizer parses as one
 * island, so no file's imports are missing when it is asked about them. Every file
 * carries its depth, because a component too large to hold whole is cut into
 * portions at a depth boundary: the files of one level import the level below and
 * nothing else, so a level is the unit that may be added — and released — together.
 */
const componentsOf = (db: Db, paths: readonly string[]): ComponentGroup[] => {
	const found = positionsOf(db, paths);
	const groups = new Map<string, ComponentGroup>();
	for (const path_ of orderOf(db, paths)) {
		// A path the tree does not know yet is its own island: it is new, and nothing
		// has learned what it imports.
		const component = found.get(path_)?.component ?? path_;
		const group = groups.get(component) ?? { id: component, files: [] };
		group.files.push({ path: path_, depth: found.get(path_)?.depth ?? 0 });
		groups.set(component, group);
	}

	return [...groups.values()].sort((a, b) => (a.files[0]?.depth ?? 0) - (b.files[0]?.depth ?? 0) || byName(a.files[0]?.path ?? "", b.files[0]?.path ?? ""));
};

/**
 * Reconcile the stored graph with this pass's scan: `changed` is what the caller
 * must re-parse, `removed` what it must forget. One file's edges decide the depth
 * of its importers, so a row is never updated alone — any change rewrites the
 * island whole, in one transaction, and a pass that saw nothing new writes nothing.
 */
const syncImports = (db: Db, entries: readonly SyncEntry[]): { changed: string[]; removed: string[] } => {
	const known = new Map<string, { mtime: number; size: number }>();
	for (const row of stmt(db, "SELECT path, mtime_ms, size FROM tree").all())
		known.set(String(row.path), { mtime: Number(row.mtime_ms), size: Number(row.size) });
	const changed = entries
		.filter((entry) => {
			const prev = known.get(entry.path);

			return prev === undefined || prev.mtime !== Math.round(entry.mtimeMs) || prev.size !== entry.size;
		})
		.map((entry) => entry.path);
	const seen = new Set(entries.map((entry) => entry.path));
	const removed = [...known.keys()].filter((path_) => !seen.has(path_)).sort(byName);
	if (changed.length === 0 && removed.length === 0) return { changed, removed };
	const graph = buildGraph(entries.map((entry) => ({ path: entry.path, edges: entry.edges })));
	const componentOf = new Map<string, string>();
	for (const component of graph.components) for (const file of component.files) componentOf.set(file, component.id);
	tx(db, () => {
		db.exec("DELETE FROM imports");
		db.exec("DELETE FROM tree");
		putEdges(db, entries);
		insertMany(
			db,
			"INSERT INTO tree (path, component, depth, imports, imported_by, mtime_ms, size) VALUES (?, ?, ?, ?, ?, ?, ?)",
			entries.map((entry) => [
				entry.path,
				componentOf.get(entry.path) ?? entry.path,
				graph.depth.get(entry.path) ?? 0,
				JSON.stringify(graph.importsOf.get(entry.path) ?? []),
				JSON.stringify(graph.importersOf.get(entry.path) ?? []),
				Math.round(entry.mtimeMs),
				entry.size,
			]),
			DEFAULTS.queryBatch,
		);
	});

	return { changed, removed };
};

export {
	DDL,
	allFacts,
	allSignKeys,
	clearFindings,
	clearGroups,
	clearPairs,
	clearStale,
	componentsOf,
	diffManifest,
	dropFacts,
	edgesOf,
	entitiesOf,
	factsOf,
	findingsFor,
	groupsOf,
	getMeta,
	getProgress,
	getState,
	hasStale,
	importersOf,
	markAllStale,
	open,
	openImports,
	orderOf,
	pairsOf,
	pathsOf,
	putEdges,
	putFacts,
	putFindings,
	putGroups,
	putPairs,
	setHeartbeat,
	setMeta,
	setProgress,
	setState,
	signRows,
	signsOf,
	syncImports,
	writeSigns,
};
export type { ComponentGroup, Db, EdgeRecord, SyncEntry };
