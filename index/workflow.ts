"use strict";

// THE INDEX: options, the sign join, the one pair loop, the build and the rule's
// two answers. The pairs to compare are a JOIN over the `eu_signs` table (two
// entities sharing a key), the pair loop is `matchPair` in the decision-maker,
// and a pair's canonical order lives with it. Store.ts is every line of SQL;
// worker.ts is the thread entry.

import * as path from "node:path";
import { pathToFileURL } from "node:url";

import { createChain } from "@md-code/utils/chain";
import type { Chain, Json, Outcome, Progress } from "@md-code/utils/chain";
import { canonicalRoot } from "@md-code/utils/fs";
import { isCliEntry } from "@md-code/utils/process";

import { dedupPairs, matchPair } from "@md-code/entities-uniqueness/decision-maker";
import { applyFilters } from "@md-code/entities-uniqueness/filter/index";
import { descriptorOf, descriptorsFor, flatten } from "@md-code/entities-uniqueness/report/findings";
import { normalizeEntities } from "@md-code/entities-uniqueness/frameworks/entrypoint";
import { createHeritageContext } from "@md-code/entities-uniqueness/matcher/inheritance";
import { parseAndExtract } from "@md-code/entities-uniqueness/normalizer/index";
import { DEFAULT_MEMORY, DEFAULTS, resolveTuning } from "@md-code/entities-uniqueness/config/defaults";
import { CATALOG_FILE, ESLINT_SCRIPT, IMPORTS_FILE, INDEX_DIR, INDEX_FILE, REPORTS_DIR, STATE } from "@md-code/entities-uniqueness/constants";
import type { EnsureState } from "@md-code/entities-uniqueness/constants";

import { pairsToCompare, signRowsOf } from "./signs";
import { allFacts, findingsFor, getMeta, getProgress, getState, hasStale, open, signRows } from "./store";
import { inWorkerThread, nodeAdapter } from "@md-code/utils/chain/node";

const strings = (value) => (Array.isArray(value) ? value.map(String) : []);

/** The rule's options, once: read by the rule to open the database, re-read by the worker. */
const resolveOptions = (input) => {
	const s = input ?? {};
	const root = canonicalRoot(String(s.root ?? process.cwd()));
	const tuning = resolveTuning({
		...(s.tuning ?? {}),
		...(s.weights ? { weights: s.weights } : {}),
		...(s.thresholds ? { thresholds: s.thresholds } : {}),
	});
	const indexDir = path.resolve(root, INDEX_DIR);
	const memory = {
		budgetMb: Number(s.memory?.budgetMb ?? s.memoryBudget ?? DEFAULT_MEMORY.budgetMb),
		chunkFiles: Math.max(1, Number(s.memory?.chunkFiles ?? DEFAULT_MEMORY.chunkFiles)),
	};
	const program = {
		batchFiles: Math.max(1, Number(s.program?.batchFiles ?? DEFAULTS.program.batchFiles)),
		minBatchFiles: Math.max(1, Number(s.program?.minBatchFiles ?? DEFAULTS.program.minBatchFiles)),
	};
	const ignoredMembers = Array.isArray(s.ignoredProperties) ? strings(s.ignoredProperties) : strings(s.ignoredMembers);
	const knownDuplicates = Array.isArray(s.knownDuplicates) ? s.knownDuplicates : [];
	const overview = s.overviewPath ?? s.overview ?? s.report;
	const engine = { root, ignoredMembers, knownDuplicates, tuning, weights: tuning.weights, thresholds: tuning.thresholds };

	return {
		root, indexDir, dbFile: path.join(indexDir, INDEX_FILE),
		importsFile: path.join(indexDir, IMPORTS_FILE),
		catalogFile: path.join(path.resolve(root, REPORTS_DIR), CATALOG_FILE),
		overview: overview === false || overview === null || overview === "" ? false : String(overview),
		pairs: s.pairs === true, verbose: s.verbose === true, progress: s.progress !== false,
		profile: s.profile === true, memory, program, ignoredMembers, knownDuplicates,
		requireExported: s.requireExported === true,
		tsconfig: s.tsconfig ? path.resolve(root, String(s.tsconfig)) : null,
		tuning, weights: tuning.weights, thresholds: tuning.thresholds, engine,
		builderLivenessMs: Math.max(1, Number(s.builderLivenessMs ?? DEFAULTS.builderLivenessMs)),
	};
};

// THE CORPUS: the build stores entities per file; the editor re-parses one file.
const corpusOf = (facts, skip = null) => {
	const entities = [];
	const owner = [];
	for (const fact of facts) {
		if (fact.path === skip) continue;
		for (const entity of JSON.parse(fact.blob)) {
			entities.push(entity);
			owner.push(fact.path);
		}
	}

	return { entities, owner };
};

const entityRecords = (file, rel, cfg, text?) => {
	const ctx = parseAndExtract(file, { requireExported: cfg.requireExported, text });

	return normalizeEntities(ctx.entities, ctx).map((entity) => ({ ...entity, sourceFile: rel }));
};

/** The worker that runs the phases lives beside this file, in the build too. */
const WORKER_URL = new URL("./worker.js", pathToFileURL(__filename));

type EnsureOutcome = Outcome<unknown> & { db?: unknown; progress?: Progress | null };

// ONE CHAIN PER PROCESS, ONE HANDLE BESIDE IT. ESLint calls the rule once per
// file, so the chain is what makes every later call free: the first call builds (in
// the CLI it blocks until the worker signals) and every later call gets that same
// answer. In an editor the chain
// never blocks: the build runs in the background and the file answers "building"
// until the index it left behind is ready. Nothing here asks a clock anything.
type Session = {
	file: string;
	handle: ReturnType<typeof open>;
	chain: Chain<unknown> | null;
	close(): void;
};

let session: Session | null = null;

const openDb = (o) => {
	if (session === null || session.file !== o.dbFile) {
		session?.close();
		const handle = open(o.dbFile);
		session = { file: o.dbFile, handle, chain: null, close: () => handle.close() };
	}

	return session.handle.db;
};

const chainOf = (o: Session, options): Chain<unknown> => {
	if (o.chain === null) {
		o.chain = createChain<unknown>({
			mode: isCliEntry(process.argv[1], ESLINT_SCRIPT) ? "sync" : "async",
			adapter: nodeAdapter,
			job: { workerUrl: WORKER_URL, data: () => JSON.parse(JSON.stringify(options)) as Json },
		});
	}

	return o.chain;
};

// ═══ THE BUILDER: WHO OWNS THE BUILD, AND IS THAT PROCESS STILL THERE ═══════
// The index says `building` and the worker writes a heartbeat while it works. A
// waiter must tell a live builder from one whose process died with the index
// still marked `building` — a fact, not a clock: the builder's pid, whether that
// pid is a running process, and the age of its last beat. A dead builder's
// `building` index will never finish, so the waiter starts its own build; a live
// one is left alone and waited for.
//
// `builderLivenessMs` is a knob, not a limit on the build: it only ages a
// heartbeat that stopped. A build that is still running keeps writing one, and a
// builder whose PROCESS is gone is caught at once — the window exists for a pid
// that a different process has since taken over.

/** One `meta` value of the index database, or null when the key was never written. */
type Meta = (key: string) => string | null;
/** The build the index names: which process owns it, and when it last beat. */
type Builder = { pid: number; heartbeat: number };

/** The `code` of a thrown system error, or "" when it carries none. */
const codeOf = (error: unknown): string =>
	typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";

/** Is this pid a living process? `EPERM` means it exists and belongs to someone else. */
const processAlive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);

		return true;
	} catch (error) {
		return codeOf(error) === "EPERM";
	}
};

/** The builder the index names, or null when no worker ever claimed the build. */
const builderOf = (meta: Meta): Builder | null => {
	const pid = Number(meta("pid") ?? "");
	const heartbeat = Number(meta("heartbeat") ?? "");

	return Number.isInteger(pid) && pid > 0 && Number.isFinite(heartbeat) && heartbeat > 0 ? { pid, heartbeat } : null;
};

/** A build whose process is gone, or whose heartbeat stopped, will never finish. */
const builderAlive = (
	builder: Builder | null,
	livenessMs: number = DEFAULTS.builderLivenessMs,
	now: number = Date.now(),
): boolean => builder !== null && processAlive(builder.pid) && now - builder.heartbeat <= livenessMs;

/** The builder's own claim, written before the first phase: pid, then the beat. */
const claimBuild = (set: (key: string, value: string) => void): void => {
	set("pid", String(process.pid));
	set("heartbeat", String(Date.now()));
};

/** What the worker reported, as the word the rule answers with. */
const reportedState = (outcome: Outcome<unknown>): EnsureState =>
	outcome.state === "ready" ? STATE.Ready : outcome.state === "failed" ? STATE.Failed : STATE.Building;

const outcomeOf = (outcome: Outcome<unknown>, db): EnsureOutcome => ({ state: reportedState(outcome), db, progress: getProgress(db), message: outcome.message });

/** Ready / building / failed. In the CLI the chain builds once and this call waits
 * for its worker's signal; outside the CLI the build runs in the background and
 * the answer is "building". A build a LIVING process owns is answered at once; an
 * index left `building` by a builder that is gone is rebuilt by this process. */
const ensure = (raw): EnsureOutcome => {
	const o = resolveOptions(raw);
	let db;
	try {
		db = openDb(o);
	} catch (err) {
		return { state: STATE.Failed, message: err?.message ? err.message : String(err) };
	}
	const state = getState(db);
	if (inWorkerThread()) return state === STATE.Ready || state === STATE.Failed ? { state, db, progress: getProgress(db) } : { state: STATE.Building, db, progress: getProgress(db) };
	if (session === null) return { state: STATE.Failed, message: "the index session was not opened" };
	const chain = chainOf(session, o);
	if (!isCliEntry(process.argv[1], ESLINT_SCRIPT)) {
		if (state === STATE.Ready && !hasStale(db)) return { state, db, progress: getProgress(db) };
		// A build this process started, or one a living process owns, is the one to
		// wait for. An index left `building` by a builder that is gone will never
		// become ready by waiting, so this process builds it itself.
		const live = builderAlive(builderOf((key) => getMeta(db, key)), o.builderLivenessMs);
		if (state === STATE.Building && (chain.state() === "running" || live))
			return { state: STATE.Building, db, progress: getProgress(db) };
		if (state === STATE.Failed) return { state, db, progress: getProgress(db) };
		void chain.run();

		return { state: STATE.Building, db, progress: getProgress(db) };
	}
	// The CLI does not answer from the database on its own: only the worker's diff
	// knows whether a file was changed or deleted, so the chain always runs and the
	// worker decides. It is one chain per process, so this is one start, not one per rule.
	const outcome = chain.run();
	if (outcome instanceof Promise) return { state: STATE.Failed, message: "the synchronous chain returned a promise" };

	return outcomeOf(outcome, db);
};

/**
 * THE ONE PAIR LOOP. The pairs come from the sign join above; the verdict and the
 * canonical order of the two sides live in the decision-maker.
 */
const comparePairs = (entities, pairs, o) => {
	if (entities.length < 2) return [];
	const opts = { ...o.engine, heritageContext: createHeritageContext(entities) };
	const matches = [];
	for (const pair of pairs || []) {
		const match = matchPair(pair.a, pair.b, opts);
		if (match) matches.push(match);
	}

	return matches;
};

/** The findings of one file, ready for `context.report`. */
const findingsOfFile = (db, rel) => findingsFor(db, rel).map(descriptorOf);

/** The editor's answer: the live file against the corpus, through the same join. */
const findingsLive = (raw, db, rel, text) => {
	const o = resolveOptions(raw);
	let live;
	try {
		live = entityRecords(path.join(o.root, rel), rel, o.engine, text);
	} catch {
		return [];
	}
	const corpus = corpusOf(allFacts(db), rel);
	const entities = [...corpus.entities, ...live];
	const ignored = new Set<string>(o.ignoredMembers || []);
	// Only the live file's own keys are looked up in the corpus: the pairs that
	// matter here all touch the live file.
	const mine = live.flatMap((entity) => signRowsOf(entity, ignored));
	const pairs = pairsToCompare(entities, [...signRows(db, [...new Set<string>(mine.map((row) => row.key))]), ...mine], o);
	const touching = pairs.filter((c) => c.a.sourceFile === rel || c.b.sourceFile === rel);
	const { kept } = applyFilters(comparePairs(entities, touching, o), { tuning: { ...(o.tuning.filters || {}), knownDuplicates: o.knownDuplicates } });
	const flat = flatten(dedupPairs(kept)).filter((m) => m.a.sourceFile === rel || m.b.sourceFile === rel);

	return descriptorsFor(flat, rel);
};

export { claimBuild, comparePairs, corpusOf, ensure, entityRecords, findingsOfFile as findingsFor, findingsLive, openDb, resolveOptions };
