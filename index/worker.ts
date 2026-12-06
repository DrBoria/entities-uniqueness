"use strict";

// THE BUILD: the phases the worker thread runs. The rule's process only spawns it
// (index/workflow.ts) and answers from the database it leaves behind.

import * as path from "node:path";
import { createRequire } from "node:module";

// The graph is built with the plain TypeScript package, the same one `node/imports`
// resolves: ts-morph carries its own copy, and SyntaxKind values differ between them.
import * as ts from "typescript";

import { chunkRanges } from "@md-code/utils/parallelism";
import { heapBudget, memoryWatch } from "@md-code/utils/process";
import { readSource, relPosix, walk } from "@md-code/utils/fs";
import { hashJson } from "@md-code/utils/hash";
import type { DigestFn, Json } from "@md-code/utils/hash";
import { digest, hashSnapshot } from "@md-code/utils/hash/node";
import { compilerOptionsOf, resolveImports, scanModule } from "@md-code/utils/import-graph";
import { createProfiler } from "@md-code/utils/profiler";
import { closeQuiet, stmt, tx as transaction } from "@md-code/utils/index";
import { workerEntry } from "@md-code/utils/chain/node";

import { DEFAULT_SEVERITY, DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { CODE, DIST_EXTENSIONS, HASH_CHARS, IMPORTS_VERSION, KIND, PAGE_KIND, RECORD_VERSION, STATE, TOOL, pageKindOf, recordVersionOf } from "@md-code/entities-uniqueness/constants";
import { dedupPairs } from "@md-code/entities-uniqueness/decision-maker";
import type { Match } from "@md-code/entities-uniqueness/decision-maker";
import { applyFilters } from "@md-code/entities-uniqueness/filter/index";
import * as pkg from "@md-code/entities-uniqueness/package.json";
import { RULE_ID, findingsOf, flatten, pairRows } from "@md-code/entities-uniqueness/report/findings";
import { groupConnectionsOf, groupMessageOf } from "@md-code/entities-uniqueness/report/group-message";
import { groupOfDuplicates, groupRecords } from "@md-code/entities-uniqueness/report/groups";
import { planGroup } from "@md-code/entities-uniqueness/report/user-report/data/group-plan";
import type { GroupPlan, PlanFinding } from "@md-code/entities-uniqueness/report/user-report/data/group-plan";
import { releaseFile, setTsConfig, withComponent } from "@md-code/entities-uniqueness/normalizer/index";
import { collectPairFacts } from "@md-code/entities-uniqueness/links/index";
import { pairKeyOf } from "@md-code/entities-uniqueness/links/table";
import { canonNamesNoFile, scopeMatchesNothing } from "@md-code/entities-uniqueness/report/notices";
import { writeReport } from "@md-code/entities-uniqueness/report/write";
import { folderEntriesOf, lintedFiles } from "@md-code/entities-uniqueness/scope/index";
import { scopeOf } from "@md-code/entities-uniqueness/scope/rules";

import { pairsToCompare, signRowsOf } from "./signs";
import { claimBuild } from "./builder";
import { comparePairs, corpusOf, entityRecords, fingerprintOf, pairInputs, resolveOptions } from "./workflow";
import { storedReport } from "./warm";
import {
	allFacts, allSignKeys, clearFindings, clearGroups, clearPairs, clearStale, componentsOf, diffManifest, dropFacts,
	getMeta, getState, markAllStale, open, openImports, pathsOf, putFacts, putFindings, putGroups, putPairs, setHeartbeat,
	setMeta, setProgress, setState, signRows, syncImports, writeSigns,
} from "./store";

/** The names of every method, sorted: one cheap change detector for the build. */
const nameHashOf = (entities) => digest([...new Set(entities.flatMap((e) => (e.methods ?? []).map((m) => m.name)))].sort().join("\n"), HASH_CHARS);

/** One stored table's row count: the numbers a build reports, without reading a row. */
const rowsIn = (db, table) => Number(stmt(db, `SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0);

/** `path#name` split at the last `#`: the two parts a page place names. */
const splitId = (id: string): { path: string; name: string } => {
	const at = id.lastIndexOf("#");

	return at < 0 ? { path: id, name: "" } : { path: id.slice(0, at), name: id.slice(at + 1) };
};

/** The page's own identity of one pair finding — the key the page's plan folds. */
const pagePairIdOf = (match: Match): string =>
	`${CODE.Duplicate}:${match.a.sourceFile ?? ""}#${match.a.name ?? ""}=>${match.b.sourceFile ?? ""}#${match.b.name ?? ""}`;

/** The findings a plan reads: the same fields the page builds from its pair rows. */
const planFindingsOf = (matches: readonly Match[]): PlanFinding[] =>
	matches.map((match) => ({
		id: pagePairIdOf(match),
		kind: pageKindOf(match.kind) ?? PAGE_KIND.Duplicate,
		...(match.tier === null ? {} : { tier: match.tier }),
		score: match.decision.score,
		left: { path: match.a.sourceFile, name: match.a.name },
		right: { path: match.b.sourceFile, name: match.b.name },
	}));

/** The line each entity id sits at, so a group can place its members. */
const entityLinesOf = (matches: readonly Match[]): Map<string, number> => {
	const lines = new Map<string, number>();
	for (const match of matches) {
		if (typeof match.a.id === "string") lines.set(match.a.id, match.a.line ?? 1);
		if (typeof match.b.id === "string") lines.set(match.b.id, match.b.line ?? 1);
	}

	return lines;
};

/** The walk a code hash applies: a directory in, the files it lists out. */
type CodeWalk = (dir: string, options: { exts: readonly string[]; ignoreDirs: readonly string[] }) => string[];

/** A content hash of a tree, injected by the caller. */
type CodeHashFn = (options: {
	dirs: readonly string[];
	exts?: readonly string[];
	skipDirs: readonly string[];
	walk: CodeWalk;
	platform: string;
	chars: number;
}) => string;

/** What this tool's fingerprint is computed from. */
type ToolFingerprintArgs = {
	// The version of the tool, so an upgrade invalidates stored facts.
	version: string;
	// The tool's config, hashed with `hashJson`: key order does not matter.
	options: Json;
	// The directories holding the tool's own code.
	codeDirs: readonly string[];
	// Extensions to include from those directories; all files when omitted.
	exts?: readonly string[];
	// Folder names the code walk never descends into.
	skipDirs: readonly string[];
	// The walker that lists the code files.
	walk: CodeWalk;
	// The platform whose path rules spell the snapshot keys.
	platform: string;
	// Hex characters kept of the options hash and the code hash.
	chars: number;
	// The digest the options are hashed with.
	digest: DigestFn;
	// The content hash the code tree is hashed with.
	hashSnapshot: CodeHashFn;
};

// The tool's own fingerprint: version, options hash and code hash, joined.
// Those are the three inputs that can change its facts without the file changing.
const toolFingerprint = (args: ToolFingerprintArgs): string =>
	`${args.version}:${hashJson(args.options, args.chars, args.digest)}:${args.hashSnapshot({
		dirs: args.codeDirs,
		exts: args.exts,
		skipDirs: args.skipDirs,
		walk: args.walk,
		platform: args.platform,
		chars: args.chars,
	})}`;

// The tool's OWN build output — the folder `tsc` and the report bundler emit into.
// It is resolved from this package's manifest, never guessed from the cwd, and the
// hash is limited to the two extensions in `DIST_EXTENSIONS`; nothing here describes the
// linted project's files.
const DIST_DIR = path.resolve(
	path.dirname(createRequire(__filename).resolve("@md-code/entities-uniqueness/package.json")),
	"dist",
);

// The graph is stale for the same reasons the index is: the code that scans, the
// tsconfig that resolves, or any file of the scope. Stats are enough — a file whose
// mtime and size did not move has the same imports.
const importsFingerprint = (o, entries) =>
	toolFingerprint({
		version: `${IMPORTS_VERSION}:${pkg.version}`,
		options: { tool: TOOL, tsconfig: o.tsconfig, scope: entries.map((entry) => [entry.path, Math.round(entry.mtimeMs), entry.size]) },
		codeDirs: [DIST_DIR],
		exts: DIST_EXTENSIONS,
		skipDirs: [],
		walk,
		platform: process.platform,
		chars: HASH_CHARS,
		digest,
		hashSnapshot,
	});

/**
 * THE GRAPH BEFORE THE PARSE. `imports.sqlite` answers which file imports which, so the
 * normalize phase can parse an island leaves-first instead of in manifest order — an
 * importer then reads a type from a file the program already holds. Building it is one
 * syntax pass and one resolution per file, no checker; a ready graph of this exact
 * scope is only read, and a build that is already running is waited for (its heartbeat
 * says whether it is alive) rather than duplicated.
 */
const ensureImports = (db, o, entries) => {
	const fingerprint = importsFingerprint(o, entries);
	const handle = openImports(o.importsFile);
	const importsDb = handle.db;
	const ready = () => getState(importsDb) === STATE.Ready && getMeta(importsDb, "fingerprint") === fingerprint && getMeta(db, "importsFingerprint") === fingerprint;
	if (ready()) return { db: importsDb, changed: [], close: () => closeQuiet(handle) };
	// No wait for another process: a graph someone else is building is their job,
	// and this worker owns the one it was asked for. Starting here is cheaper than
	// sleeping on a heartbeat that is not a promise.
	setState(importsDb, STATE.Building);
	setHeartbeat(importsDb, Date.now());
	const optionsByConfig = new Map();
	const optionsOf = (config) => {
		const key = config ?? "";
		const known = optionsByConfig.get(key);
		if (known !== undefined) return known;
		const options = compilerOptionsOf(config, ts);
		optionsByConfig.set(key, options);

		return options;
	};
	const scanned = [];
	for (const entry of entries) {
		const abs = path.join(o.root, entry.path);
		const source = readSource(abs);
		if (source === null) continue;
		const config = ts.findConfigFile(path.dirname(abs), ts.sys.fileExists) ?? o.tsconfig;
		const edges = resolveImports(scanModule(abs, source.text).imports, { fileName: abs, options: optionsOf(config) });
		scanned.push({
			path: entry.path,
			mtimeMs: source.mtimeMs,
			size: source.size,
			// Graph paths are the index's own: root-relative, so a file and the file it
			// imports are the same string the manifest uses.
			edges: edges.map((edge) => ({ ...edge, resolved: edge.external || edge.resolved === null ? null : relPosix(o.root, edge.resolved) })),
		});
	}
	const { changed } = syncImports(importsDb, scanned);
	transaction(importsDb, () => {
		setMeta(importsDb, "files", String(scanned.length));
		setMeta(importsDb, "builtAt", String(Date.now()));
		setMeta(importsDb, "fingerprint", fingerprint);
		setState(importsDb, STATE.Ready);
		setHeartbeat(importsDb, Date.now());
		setMeta(db, "importsFingerprint", fingerprint);
	});

	return { db: importsDb, changed, close: () => closeQuiet(handle) };
};

const runPhases = async (db, o, beat) => {
	const started = Date.now();
	const profiler = createProfiler({ enabled: o.profile });
	// The shared watchdog measures; the sentence a crossed step is reported in is
	// this tool's own.
	heapBudget(o.memory.budgetMb);
	const watch = memoryWatch(o.memory.budgetMb, DEFAULTS.memoryWatchSteps);
	const noteMemory = (_phase: string): void => {
		for (const _step of watch.note()) {
			// The watchdog only measures: the rule's streams carry ESLint's output and
			// nothing else, so a crossed step is not printed here.
		}
	};
	// What the last build left behind, before this one marks the index as building.
	const prior = getState(db);
	// Builder identity first: a waiter that sees `building` must be able to tell a
	// live build from one whose process died with the index still marked so.
	claimBuild((key, value) => setMeta(db, key, value));
	setState(db, STATE.Building);
	setProgress(db, { stage: "scope", done: 0, total: 0 });
	try {
		// index files: the files ESLint lints for this rule, plus every configured
		// `entitiesFolder` — a folder may sit outside the lint root, and its own
		// config decides what it holds. `lintFiles` runs once per build.
		const linted = await lintedFiles({ cwd: o.root });
		const folders = await folderEntriesOf({ cwd: o.root, folders: o.canonFolders, linted });
		if (folders.missing.length > 0) throw new Error(canonNamesNoFile(folders.missing, "entitiesFolder"));
		const byPath = new Map<string, (typeof folders.entries)[number]>();
		const scoped = await scopeOf({ cwd: o.root, ruleId: RULE_ID, linted });
		// The files ESLint hands this rule: only these can carry a message.
		const reportable = new Set(scoped.map((entry) => entry.path));
		for (const entry of scoped) byPath.set(entry.path, entry);
		for (const entry of folders.entries) byPath.set(entry.path, entry);
		const entries = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
		// A RULE THAT IS ON AND A PROJECT ESLINT LISTS NOTHING FOR IS A CONFIG ERROR,
		// not a clean workspace: the index would be empty, every file would read as
		// "no duplicates", and the user could not tell the two apart.
		if (entries.length === 0) throw new Error(scopeMatchesNothing(o.root));
		// AN INDEX WRITTEN UNDER ANOTHER RECORD SHAPE IS OBSOLETE WHOLE: every stored
		// fact came from a record this build does not produce, so the manifest must call
		// every file dirty even though no source changed. A change of OPTIONS alone keeps
		// the record version, so it does not mark anything.
		if (recordVersionOf(getMeta(db, "fingerprint")) !== String(RECORD_VERSION)) markAllStale(db);
		const { added, stale, removed } = diffManifest(db, entries);
		const fingerprint = fingerprintOf(o, entries);
		// NOTHING CHANGED, THE LAST BUILD FINISHED AND THIS TOOL BUILT THAT INDEX: the
		// pairs and findings are still the answer, so the worker answers at once
		// instead of parsing the same corpus again. The diff has just run, so a changed
		// or deleted file is never behind this gate, and the fingerprint keeps a rebuilt
		// tool from serving rows an older build wrote.
		if (added.length === 0 && stale.length === 0 && removed.length === 0 && prior === STATE.Ready) {
			const { entities } = corpusOf(allFacts(db));
			if (getMeta(db, "fingerprint") === fingerprint && getMeta(db, "namesHash") === nameHashOf(entities)) {
				// THE PAGE IS WRITTEN ON EVERY RUN, warm or not: an `overviewPath` a reader
				// configured is a demand, not a side effect of a rebuild.
				writeReport({ root: o.root, overviewPath: o.overviewPath }, storedReport(db, o));
				transaction(db, () => {
					setState(db, STATE.Ready);
					setHeartbeat(db, Date.now());
					setProgress(db, { stage: STATE.Ready, done: entries.length, total: entries.length });
				});
				beat(entries.length, entries.length, STATE.Ready);

				return { files: entries.length, entities: entities.length, pairs: rowsIn(db, "eu_pairs"), findings: rowsIn(db, "eu_findings"), ms: Date.now() - started };
			}
		}
		const todo = [...added, ...stale];
		const total = todo.length;
		setProgress(db, { stage: "normalize", done: 0, total });
		beat(0, Math.max(1, total), "normalize");
		// the explicit tsconfig override, before anything asks the program a question
		setTsConfig(o.tsconfig);
		// imports: the graph decides which files parse together, and in what order
		const graph = ensureImports(db, o, entries);
		const groups = componentsOf(graph.db, todo);
		// normalize: only the files the manifest calls new or stale — one component at a
		// time, leaves first, written in chunks so progress and the heartbeat keep moving
		profiler.phase("normalize", (meter) => {
			meter.rows(groups.length);
			let done = 0;
			let pending = [];
			const flush = () => {
				if (pending.length === 0) return;
				const rows = pending;
				pending = [];
				transaction(db, () => putFacts(db, rows));
				setHeartbeat(db, Date.now());
				setProgress(db, { stage: "normalize", done, total });
				beat(done, Math.max(1, total), "normalize");
				noteMemory("normalize");
			};
			for (const component of groups) {
				withComponent(
					component,
					(rel) => {
						const abs = path.join(o.root, rel);
						const source = readSource(abs);
						done += 1;
						if (source === null) {
							dropFacts(db, [rel]);

							return;
						}
							const entities = entityRecords(abs, rel, o);
						pending.push({ path: rel, mtimeMs: source.mtimeMs, size: source.size, fingerprint: digest(JSON.stringify(entities), HASH_CHARS), blob: JSON.stringify(entities) });
						meter.files(1);
						meter.mbRead(source.size / (1024 * 1024));
						if (pending.length >= o.memory.chunkFiles) flush();
					},
					{ batchFiles: o.program.batchFiles, minBatchFiles: o.program.minBatchFiles, budgetMb: o.memory.budgetMb, release: releaseFile },
				);
			}
			flush();
		});
		graph.close();
		// signs: the join keys of every entity — a member name, a base name, a value
		// leaf — refreshed when the corpus changes at all
		const { entities, owner } = corpusOf(allFacts(db));
		const namesHash = nameHashOf(entities);
		if (todo.length > 0 || getMeta(db, "namesHash") !== namesHash) {
			const rowsByPath = profiler.phase("signs", () => {
				const map = new Map();
				const ignored = new Set<string>(o.ignoredMembers || []);
				entities.forEach((entity, i) => {
					if (!map.has(owner[i])) map.set(owner[i], []);
					map.get(owner[i]).push(...signRowsOf(entity, ignored));
				});

				return map;
			});
			const paths = pathsOf(db);
			for (const range of chunkRanges(paths.length, o.memory.chunkFiles)) {
				transaction(db, () => {
					for (const rel of paths.slice(range.from, range.to)) {
						writeSigns(db, rel, rowsByPath.get(rel) ?? []);
						clearStale(db, [rel]);
					}
				});
				noteMemory("signs");
			}
			setMeta(db, "namesHash", namesHash);
		}
		setHeartbeat(db, Date.now());
		// compare: the sign rows, then the join over them
		const rows = profiler.phase("compare", () => {
			const keys = allSignKeys(db);
			const batch = DEFAULTS.queryBatch;
			const all = [];
			for (let from = 0; from < keys.length; from += batch) all.push(...signRows(db, keys.slice(from, from + batch)));

			return all;
		});
		setProgress(db, { stage: "compare", done: 0, total: Math.max(1, entities.length) });
		const toCompare = pairsToCompare(entities, rows, pairInputs(o));
		const matches = profiler.phase("match", () => comparePairs(entities, toCompare, o));
		noteMemory("compare");
		// filter: what the user's own config keeps out of the report
		const { kept } = applyFilters(matches, { knownDuplicates: o.knownDuplicates });
		const verdicts = dedupPairs(kept);
		// A GROUP is several entities that FULLY duplicate each other: the fold runs
		// over the duplicate pairs only (a partial is not a copy of anything) and
		// keeps components of `groupMinMembers` or more — a two-member component is
		// just the pair it already is, reported as a duplicate finding.
		const groupList = groupOfDuplicates(
			verdicts
				.filter((match) => match.kind === KIND.Duplicate)
				.map((match) => ({ a: match.a.id, b: match.b.id, confidence: match.decision.confidence, tier: match.tier })),
			o.thresholds.warn,
			o.groupMinMembers,
		);
		// THE PAGE DRAWS THE PAIRS THE LINTER CAN REPORT: a copy ESLint never visits
		// has no message, so the page must not draw it or store it. The plan below
		// reads THIS list, so the rule and the page fold exactly the same pairs.
		const pageMatches = verdicts.filter((match) => reportable.has(String(match.a.sourceFile ?? "")));
		// THE PAGE'S OWN PLAN says which pairs a group folds and which pair its
		// sentence describes; the rule reads the same plan, so the two cannot drift.
		const planFindings = planFindingsOf(pageMatches);
		const lines = entityLinesOf(pageMatches);
		// A MESSAGE NEEDS A FILE ESLINT VISITS: the group's one message is filed at its
		// anchor when the linter visits it, else at the first tab that is. A group with
		// no such member has nowhere to print, so it is not stored or drawn.
		const placed: { group: (typeof groupList)[number]; plan: GroupPlan; place: string }[] = [];
		for (const group of groupList) {
			const plan = planGroup({ members: group.members, canonical: group.canonical }, planFindings);
			if (plan === null) continue;
			// A GROUP PRINTS AT ITS ANCHOR WHEN ESLINT VISITS IT, ELSE AT THE FIRST
			// MEMBER IT DOES VISIT. The canonical side of a group may sit outside the
			// lint root; the group still owes one message in a copy's section.
			const place = [plan.anchor, ...plan.tabs.map((tab) => tab.member)].find((member) => reportable.has(splitId(member).path));
			if (place !== undefined) placed.push({ group, plan, place });
		}
		const plans = placed.map((entry) => entry.plan);
		const keptGroups = placed.map((entry) => entry.group);
		const folded = new Set(plans.flatMap((plan) => plan.foldedIds));
		// A member of a group is drawn by the group row: every finding filed at that
		// declaration is folded, whatever its kind — a member is not a row of its own.
		const foldedMembers = new Set(plans.flatMap((plan) => [plan.anchor, ...plan.tabs.map((tab) => tab.member)]));
		// THE LANES ARE RESOLVED ONCE, BEFORE THE MESSAGE: the rule's group text and
		// the page's ribbons read the very same `linksBySignal` answer.
		const pairFacts = profiler.phase("links", () =>
			collectPairFacts({
				root: o.root,
				matches: pageMatches,
				entities,
				ignoredMembers: o.ignoredMembers,
				tuning: {},
				scoring: o.scoring,
			}),
		);
		const groupRows = placed.map(({ plan, place }) => {
			const sources = plan.tabs.flatMap((tab) => {
				const match = pageMatches.find((entry) => pagePairIdOf(entry) === tab.pairId);
				if (match === undefined) return [];
				const facts = pairFacts.get(pairKeyOf(match.a, match.b));
				if (facts === undefined) return [];

				return [{ leftPath: String(match.a.sourceFile ?? ""), rightPath: String(match.b.sourceFile ?? ""), links: facts.links }];
			});
			const message = groupMessageOf({ connections: groupConnectionsOf(sources) });
			const at = splitId(place);
			const line = lines.get(place) ?? 1;

			return { path: at.path, line, column: 1, endLine: line, endColumn: 1, severity: DEFAULT_SEVERITY, rule: RULE_ID, kind: CODE.GroupOfDuplicates, message };
		});
		// A PAIR FOLDED INTO A GROUP PRINTS NOTHING: the group row is its only row.
		const findings = [
			...findingsOf(flatten(pageMatches.filter((match) => !folded.has(pagePairIdOf(match)) && !foldedMembers.has(match.a.id)))),
			...groupRows,
		];
		const result = {
			files: entries.length, entityCount: entities.length, entities, matches: pageMatches, dropped: [],
			pairsToCompare: toCompare,
			weights: o.weights, thresholds: o.thresholds, ignoredMembers: o.ignoredMembers, verbose: false,
		};
		transaction(db, () => {
			clearPairs(db);
			putPairs(db, pairRows(pageMatches));
			clearFindings(db);
			putFindings(db, findings);
		});
		const finished = { ...result, groupsOfDuplicates: keptGroups, pairFacts };
		const written = profiler.phase("report", () => {
			transaction(db, () => {
				clearGroups(db);
				putGroups(db, groupRecords(keptGroups));
			});

			return writeReport({ root: o.root, overviewPath: o.overviewPath }, finished);
		});
		void written;
		// done: one transaction, so the ready state never means half data
		transaction(db, () => {
			setMeta(db, "builtAt", String(Date.now()));
			setMeta(db, "files", String(entries.length));
			setMeta(db, "fingerprint", fingerprint);
			setMeta(db, "profile", JSON.stringify(profiler.rows()));
			setMeta(db, "message", "");
			setState(db, STATE.Ready);
			setHeartbeat(db, Date.now());
			setProgress(db, { stage: STATE.Ready, done: entries.length, total: entries.length });
		});
		beat(Math.max(1, total), Math.max(1, total), STATE.Ready);

		return { files: entries.length, entities: entities.length, pairs: verdicts.length, findings: findings.length, ms: Date.now() - started };
	} catch (err) {
		const message = err?.message ? err.message : String(err);
		try {
			transaction(db, () => {
				setMeta(db, "message", message);
				setState(db, STATE.Failed);
				setHeartbeat(db, Date.now());
			});
		} catch {
			// The index is already broken; the original error is the one to report.
		}
		throw err;
	}
};

const build = (raw, beat) => {
	const o = resolveOptions(raw);

	return runPhases(open(o.dbFile).db, o, beat);
};


export { build };
export type BuildOptions = Parameters<typeof build>[0];

workerEntry((data, beat) => build(data, beat), TOOL);
