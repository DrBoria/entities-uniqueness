"use strict";

// THE BUILD: the phases the worker thread runs. The rule's process only spawns it
// (index/workflow.ts) and answers from the database it leaves behind.

import * as path from "node:path";

// The graph is built with the plain TypeScript package, the same one `node/imports`
// resolves: ts-morph carries its own copy, and SyntaxKind values differ between them.
import * as ts from "typescript";

import { chunkRanges } from "@md-code/utils/parallelism";
import { heapBudget, memoryWatch } from "@md-code/utils/process";
import { readSource, relPosix, walk } from "@md-code/utils/fs";
import { hashJson, type DigestFn, type Json } from "@md-code/utils/hash";
import { digest, hashSnapshot } from "@md-code/utils/hash/node";
import { compilerOptionsOf, resolveImports, scanModule } from "@md-code/utils/import-graph";
import { createProfiler } from "@md-code/utils/profiler";
import { closeQuiet, stmt, tx as transaction } from "@md-code/utils/index";
import { workerEntry } from "@md-code/utils/chain/node";

import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { GROUP_MIN_MEMBERS, CODE_SKIP_DIRS, HASH_CHARS, IMPORTS_VERSION, KIND, PROFILE_TABLE, STATE, TOOL } from "@md-code/entities-uniqueness/constants";
import { decideFacts, dedupPairs } from "@md-code/entities-uniqueness/decision-maker";
import { applyFilters } from "@md-code/entities-uniqueness/filter/index";
import { eslintProbeOf, indexFiles } from "@md-code/entities-uniqueness/index/corpus";
import { RULE_ID, findingsOf, flatten, pairRows } from "@md-code/entities-uniqueness/report/findings";
import { groupOfDuplicates, groupRecords } from "@md-code/entities-uniqueness/report/groups";
import { releaseFile, setTsConfig, withComponent } from "@md-code/entities-uniqueness/normalizer/index";
import { collectPairFacts } from "@md-code/entities-uniqueness/links/index";
import { indexScope, indexSummary } from "@md-code/entities-uniqueness/report/notices";
import { say, terminalSummary, writeReports } from "@md-code/entities-uniqueness/report/write";

import { pairsToCompare, signRowsOf } from "./signs";
import { claimBuild, comparePairs, corpusOf, entityRecords, resolveOptions } from "./workflow";
import {
	allFacts, allSignKeys, clearFindings, clearGroups, clearPairs, clearStale, componentsOf, diffManifest, dropFacts,
	getMeta, getState, open, openImports, pathsOf, putFacts, putFindings, putGroups, putPairs, setHeartbeat,
	setMeta, setProgress, setState, signRows, syncImports, writeSigns,
} from "./store";

/** The names of every method, sorted: one cheap change detector for the build. */
const nameHashOf = (entities) => digest([...new Set(entities.flatMap((e) => (e.methods ?? []).map((m) => m.name)))].sort().join("\n"), HASH_CHARS);

/** One stored table's row count: the numbers a build reports, without reading a row. */
const rowsIn = (db, table) => Number(stmt(db, `SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0);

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

// The graph is stale for the same reasons the index is: the code that scans, the
// tsconfig that resolves, or any file of the scope. Stats are enough — a file whose
// mtime and size did not move has the same imports.
const importsFingerprint = (o, entries) =>
	toolFingerprint({
		version: String(IMPORTS_VERSION),
		options: { tool: TOOL, tsconfig: o.tsconfig, scope: entries.map((entry) => [entry.path, Math.round(entry.mtimeMs), entry.size]) },
		codeDirs: [path.resolve(__dirname, "..")],
		skipDirs: CODE_SKIP_DIRS,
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
	const budgetMb = heapBudget(o.memory.budgetMb);
	const watch = memoryWatch(o.memory.budgetMb, DEFAULTS.memoryWatchSteps);
	const noteMemory = (phase: string): void => {
		for (const step of watch.note()) process.stderr.write(`${TOOL}: ${Math.round(step * 100)} % of ${budgetMb} MB · phase ${phase}\n`);
	};
	// What the last build left behind, before this one marks the index as building.
	const prior = getState(db);
	// Builder identity first: a waiter that sees `building` must be able to tell a
	// live build from one whose process died with the index still marked so.
	claimBuild((key, value) => setMeta(db, key, value));
	setState(db, STATE.Building);
	setProgress(db, { stage: "scope", done: 0, total: 0 });
	try {
		// index files: the index owns exactly the files ESLint lints
		const probe = await eslintProbeOf(o.root);
		const entries = (await indexFiles({ cwd: o.root, probe, rule: RULE_ID })).slice().sort((a, b) => a.path.localeCompare(b.path));
		const { added, stale, removed } = diffManifest(db, entries);
		// NOTHING CHANGED AND THE LAST BUILD FINISHED: the pairs and findings of that
		// build are still the answer, so the worker answers at once instead of parsing
		// the same corpus again. The diff has just run, so a changed or deleted file is
		// never behind this gate.
		if (added.length === 0 && stale.length === 0 && removed.length === 0 && prior === STATE.Ready) {
			const { entities } = corpusOf(allFacts(db));
			if (getMeta(db, "namesHash") === nameHashOf(entities)) {
				transaction(db, () => {
					setState(db, STATE.Ready);
					setHeartbeat(db, Date.now());
					setProgress(db, { stage: STATE.Ready, done: entries.length, total: entries.length });
				});
				beat(entries.length, entries.length, STATE.Ready);
				if (o.progress) say(indexScope(entries.length, 0));

				return { files: entries.length, entities: entities.length, pairs: rowsIn(db, "eu_pairs"), findings: rowsIn(db, "eu_findings"), ms: Date.now() - started };
			}
		}
		const todo = [...added, ...stale];
		const total = todo.length;
		setProgress(db, { stage: "normalize", done: 0, total });
		beat(0, Math.max(1, total), "normalize");
		if (o.progress) say(indexScope(entries.length, total));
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
						const entities = entityRecords(abs, rel, o.engine);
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
		const toCompare = pairsToCompare(entities, rows, o);
		const matches = profiler.phase("match", () => comparePairs(entities, toCompare, o));
		noteMemory("compare");
		// filter, facts: the catalog's view of the same verdicts
		const { kept } = applyFilters(matches, { tuning: { ...(o.tuning.filters || {}), knownDuplicates: o.knownDuplicates } });
		const verdicts = dedupPairs(kept);
		const facts = decideFacts(toCompare, { weights: o.weights, thresholds: o.thresholds, tuning: o.tuning, ignoredMembers: o.ignoredMembers });
		const findings = findingsOf(flatten(verdicts));
		const pairs = verdicts;
		const result = {
			files: entries.length, entityCount: entities.length, entities, matches: pairs, dropped: [],
			pairsToCompare: toCompare, facts,
			weights: o.weights, thresholds: o.thresholds, tuning: o.tuning, ignoredMembers: o.ignoredMembers, verbose: o.verbose,
		};
		transaction(db, () => {
			clearPairs(db);
			putPairs(db, pairRows(verdicts));
			clearFindings(db);
			putFindings(db, findings);
		});
		// report: the groups of duplicates are a fold of the pairs just stored, so they
		// are built and written in the same phase as the artifacts that show them
		// links: ONE resolution per pair, before any artifact exists — the markdown
		// report prints this table, the catalog stores it and the page draws it, so
		// the three can never disagree about which lines are connected.
		const pairFacts = profiler.phase("links", () =>
			collectPairFacts({
				root: o.root,
				matches: verdicts,
				entities,
				ignoredMembers: o.ignoredMembers,
				tuning: o.tuning,
			}),
		);
		const finished = { ...result, groupsOfDuplicates: [], pairFacts };
		const written = profiler.phase("report", () => {
			// A GROUP is several entities that FULLY duplicate each other: the fold runs
			// over the duplicate pairs only (a partial is not a copy of anything) and
			// keeps components of three or more files — a two-member component is just
			// the pair it already is, reported as a duplicate finding.
			const groups = groupOfDuplicates(
				verdicts
					.filter((match) => match.kind === KIND.Duplicate)
					.map((match) => ({ a: match.a.id, b: match.b.id, confidence: match.decision.confidence, tier: match.tier })),
				o.thresholds.warn,
			).filter((group) => group.members.length >= GROUP_MIN_MEMBERS);
			finished.groupsOfDuplicates = groups;
			transaction(db, () => {
				clearGroups(db);
				putGroups(db, groupRecords(groups));
			});

			return writeReports(
				{ root: o.root, out: o.catalogFile, overview: o.overview, pairs: o.pairs, verbose: o.verbose, ignoredMembers: o.ignoredMembers, tuning: o.tuning, weights: o.weights, thresholds: o.thresholds },
				finished,
			);
		});
		if (o.progress) say(indexSummary(terminalSummary({ root: o.root, verbose: o.verbose, ignoredMembers: o.ignoredMembers, tuning: o.tuning }, finished, written)));
		// done: one transaction, so the ready state never means half data
		transaction(db, () => {
			setMeta(db, "builtAt", String(Date.now()));
			setMeta(db, "files", String(entries.length));
				setMeta(db, "fingerprint", toolFingerprint({ version: "1", options: { tuning: o.tuning, ignoredMembers: o.ignoredMembers, exportPath: o.catalogFile }, codeDirs: [path.resolve(__dirname, "..")], skipDirs: CODE_SKIP_DIRS, walk, platform: process.platform, chars: HASH_CHARS, digest, hashSnapshot }));
			setMeta(db, "profile", JSON.stringify(profiler.rows()));
			setMeta(db, "message", "");
			setState(db, STATE.Ready);
			setHeartbeat(db, Date.now());
			setProgress(db, { stage: STATE.Ready, done: entries.length, total: entries.length });
		});
		beat(Math.max(1, total), Math.max(1, total), STATE.Ready);
		if (o.profile) say(profiler.render(PROFILE_TABLE));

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

workerEntry((data, beat) => build(data, beat));
