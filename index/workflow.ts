"use strict";

// THE INDEX: the sign join, the one pair loop, the build and the rule's two
// answers. The pairs to compare are a JOIN over the `eu_signs` table, the pair
// loop is `matchPair`, and the options are resolved ONCE (`./options`).

import * as path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import type { DatabaseSync } from "node:sqlite";

import { createChain } from "@md-code/utils/chain";
import type { Chain, Json, Outcome, Progress } from "@md-code/utils/chain";
import { SCORING_VERSION } from "@md-code/utils/evidence/scoring";
import { walk } from "@md-code/utils/fs";
import { digest, hashSnapshot } from "@md-code/utils/hash/node";
import { isCliEntry } from "@md-code/utils/process";

import { dedupPairs, matchPair, sentenceOf } from "@md-code/entities-uniqueness/decision-maker";
import { inFolder } from "@md-code/entities-uniqueness/config/paths";
import { applyFilters } from "@md-code/entities-uniqueness/filter/index";
import { descriptorOf, descriptorsFor, flatten } from "@md-code/entities-uniqueness/report/findings";
import { normalizeEntities } from "@md-code/entities-uniqueness/frameworks/entrypoint";
import { createHeritageContext } from "@md-code/entities-uniqueness/matcher/inheritance";
import { parseAndExtract } from "@md-code/entities-uniqueness/normalizer/index";
import { PAIR_LIMITS } from "@md-code/entities-uniqueness/config/defaults";
import { ESLINT_SCRIPT, DIST_EXTENSIONS, HASH_CHARS, RECORD_VERSION, STATE } from "@md-code/entities-uniqueness/constants";
import type { EnsureState } from "@md-code/entities-uniqueness/constants";
import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";
import type { Match } from "@md-code/entities-uniqueness/decision-maker";
import * as pkg from "@md-code/entities-uniqueness/package.json";
import type { ScopeEntry } from "@md-code/entities-uniqueness/scope/rules";

import { builderAlive, builderOf } from "./builder";
import { resolveOptions } from "./options";
import type { Options } from "./options";
import { pairsToCompare, signRowsOf } from "./signs";
import { allFacts, findingsFor, getMeta, getProgress, getState, hasStale, open, signRows } from "./store";
import { inWorkerThread, nodeAdapter } from "@md-code/utils/chain/node";

/** What the pair join needs from the options: the ignore list and its limits. */
const pairInputs = (o: Options): { ignoredMembers: readonly string[]; tuning: { pairsToCompare: typeof PAIR_LIMITS } } => ({
	ignoredMembers: o.ignoredMembers,
	tuning: { pairsToCompare: PAIR_LIMITS },
});

// ── THE INDEX'S FINGERPRINT ────────────────────────────────────────────────
// What the index was built with: the TOOL'S OWN VERSION, the options the verdict
// reads, and the scope's file stamps. A rebuilt or upgraded tool must never answer
// from rows an older build wrote, so the version is the fingerprint's first word
// and `ensure` can check it without re-listing the scope.
// The SCORING ENGINE'S VERSION is part of it too: the engine lives in another
// package, so a new arithmetic must make the index rebuild even though this
// tool's own version did not move.
const fingerprintOf = (o: Options, entries: readonly ScopeEntry[]): string =>
	`${pkg.version}:${RECORD_VERSION}:${SCORING_VERSION}:${digest(
		JSON.stringify({
			categories: o.scoring.categories,
			confidence: o.scoring.confidence,
			decision: { threshold: o.scoring.threshold },
			ignoredMembers: o.ignoredMembers,
			knownDuplicates: o.knownDuplicates,
			canonFolders: o.canonFolders,
			groupMinMembers: o.groupMinMembers,
			tsconfig: o.tsconfig,
			requireExported: o.requireExported,
			// WHERE the index lives is part of what it was built with: a user who
			// moves it must not be served rows written for another place.
			indexPath: path.relative(o.root, o.indexPath),
			indexFile: o.indexFile,
			scope: entries.map((entry) => [entry.path, Math.round(entry.mtimeMs), entry.size]),
		}),
		HASH_CHARS,
	)}:${codeHash()}`;

// The tool's OWN build output: a rebuilt rule must never answer from rows an older
// build wrote, so its code is part of the fingerprint the index checks.
const DIST_DIR = path.resolve(
	path.dirname(createRequire(__filename).resolve("@md-code/entities-uniqueness/package.json")),
	"dist",
);

const codeHash = (): string =>
	hashSnapshot({
		dirs: [DIST_DIR],
		exts: DIST_EXTENSIONS,
		skipDirs: [],
		walk,
		platform: process.platform,
		chars: HASH_CHARS,
	});

/** Was the stored index written by THIS build of the tool? */
const builtByThisVersion = (fingerprint: string | null): boolean =>
	typeof fingerprint === "string" && fingerprint.startsWith(`${pkg.version}:${RECORD_VERSION}:`);

// THE CORPUS: the build stores entities per file; the editor re-parses one file.
const storedEntity = (raw: EntityLike): StoredEntity => ({
	...raw,
	name: String(raw.name ?? ""),
	sourceFile: String(raw.sourceFile ?? ""),
});

const corpusOf = (facts: readonly { path: string; blob: string }[], skip: string | null = null) => {
	const entities: StoredEntity[] = [];
	const owner: string[] = [];
	for (const fact of facts) {
		if (fact.path === skip) continue;
		for (const entity of JSON.parse(fact.blob) as EntityLike[]) {
			entities.push(storedEntity(entity));
			owner.push(fact.path);
		}
	}

	return { entities, owner };
};

const entityRecords = (file: string, rel: string, cfg: { requireExported: boolean }, text?: string): EntityLike[] => {
	const ctx = parseAndExtract(file, { requireExported: cfg.requireExported, text });

	// ONE PATH FORM: the entity's id and sourceFile are both relative to the lint
	// root, so the index, the page and the message name a file the same way.
	return normalizeEntities(ctx.entities, ctx).map((entity) => ({
		...entity,
		sourceFile: rel,
		id: `${rel}#${String(entity.name ?? "")}`,
	}));
};
/** The worker that runs the phases lives beside this file, in the build too. */
const WORKER_URL = new URL("./worker.js", pathToFileURL(__filename));

type EnsureOutcome = Outcome<unknown> & { db?: DatabaseSync; progress?: Progress | null };

/** An entity as the index stores it: the two fields every consumer needs are there. */
type StoredEntity = EntityLike & { readonly name: string; readonly sourceFile: string };

// ONE CHAIN PER PROCESS, ONE HANDLE BESIDE IT. ESLint calls the rule once per
// file, so the chain is what makes every later call free: the first call builds
// (in the CLI it blocks until the worker signals) and every later call gets that
// same answer. In an editor the chain never blocks: the build runs in the
// background and the file answers "building" until the index is ready.
type Session = { file: string; handle: ReturnType<typeof open>; chain: Chain<unknown> | null; close(): void };

let session: Session | null = null;

const openDb = (o: Options) => {
	if (session === null || session.file !== o.dbFile) {
		session?.close();
		const handle = open(o.dbFile);
		session = { file: o.dbFile, handle, chain: null, close: () => handle.close() };
	}

	return session.handle.db;
};

const chainOf = (s: Session, options: Options): Chain<unknown> => {
	if (s.chain === null) {
		s.chain = createChain<unknown>({
			mode: isCliEntry(process.argv[1], ESLINT_SCRIPT) ? "sync" : "async",
			adapter: nodeAdapter,
			job: { workerUrl: WORKER_URL, data: () => JSON.parse(JSON.stringify(options)) as Json },
		});
	}

	return s.chain;
};

/** What the worker reported, as the word the rule answers with. */
const reportedState = (outcome: Outcome<unknown>): EnsureState =>
	outcome.state === "ready" ? STATE.Ready : outcome.state === "failed" ? STATE.Failed : STATE.Building;

const outcomeOf = (outcome: Outcome<unknown>, db: DatabaseSync): EnsureOutcome => ({
	state: reportedState(outcome),
	db,
	progress: getProgress(db),
	message: outcome.message,
});

/** Ready / building / failed, from the one chain this process owns. */
const ensure = (raw: Parameters<typeof resolveOptions>[0]): EnsureOutcome => {
	const o = resolveOptions(raw);
	let db: DatabaseSync;
	try {
		db = openDb(o);
	} catch (error) {
		return { state: STATE.Failed, message: error instanceof Error ? error.message : String(error) };
	}
	const state = getState(db);
	if (inWorkerThread())
		return state === STATE.Ready || state === STATE.Failed
			? { state, db, progress: getProgress(db) }
			: { state: STATE.Building, db, progress: getProgress(db) };
	if (session === null) return { state: STATE.Failed, message: "the index session was not opened" };
	const chain = chainOf(session, o);
	if (!isCliEntry(process.argv[1], ESLINT_SCRIPT)) {
		if (state === STATE.Ready && !hasStale(db) && builtByThisVersion(getMeta(db, "fingerprint"))) return { state, db, progress: getProgress(db) };
		const live = builderAlive(builderOf((key) => getMeta(db, key)), o.builderLivenessMs);
		if (state === STATE.Building && (chain.state() === "running" || live))
			return { state: STATE.Building, db, progress: getProgress(db) };
		if (state === STATE.Failed) return { state, db, progress: getProgress(db) };
		void chain.run();

		return { state: STATE.Building, db, progress: getProgress(db) };
	}
	const outcome = chain.run();
	if (outcome instanceof Promise) return { state: STATE.Failed, message: "the synchronous chain returned a promise" };

	return outcomeOf(outcome, db);
};

/**
 * THE ONE PAIR LOOP. The pairs come from the sign join; the verdict and the
 * canonical order of the two sides live in the decision-maker.
 */
const comparePairs = (entities: readonly EntityLike[], pairs: readonly { a: EntityLike; b: EntityLike }[], o: Options): Match[] => {
	if (entities.length < 2) return [];
	const options = { scoring: o.scoring, ignoredMembers: o.ignoredMembers, heritage: createHeritageContext(entities) };
	const matches: Match[] = [];
	for (const pair of pairs) {
		const match = matchPair(pair.a, pair.b, options);
		// THE COPY IS SIDE A: a pair's one message prints in the file that is not a
		// configured canon folder, never in the canonical file itself.
		if (match && inFolder(String(match.a.sourceFile ?? ""), o.canonFolders) && !inFolder(String(match.b.sourceFile ?? ""), o.canonFolders)) {
			matches.push({ ...match, a: match.b, b: match.a, reason: sentenceOf(match.b, match.a, match.decision) });
			continue;
		}
		if (match) matches.push(match);
	}

	return matches;
};

/** The findings of one file, ready for `context.report`. */
const findingsOfFile = (db: DatabaseSync, rel: string) => findingsFor(db, rel).map(descriptorOf);

/** The editor's answer: the live file against the corpus, through the same join. */
const findingsLive = (raw: Parameters<typeof resolveOptions>[0], db: DatabaseSync, rel: string, text: string) => {
	const o = resolveOptions(raw);
	let live: EntityLike[];
	try {
		live = entityRecords(path.join(o.root, rel), rel, o, text);
	} catch {
		return [];
	}
	const corpus = corpusOf(allFacts(db), rel);
	const entities = [...corpus.entities, ...live];
	const ignored = new Set<string>(o.ignoredMembers);
	// Only the live file's own keys are looked up in the corpus: the pairs that
	// matter here all touch the live file.
	const mine = live.flatMap((entity) => signRowsOf(entity, ignored));
	const pairs = pairsToCompare(entities, [...signRows(db, [...new Set<string>(mine.map((row) => row.key))]), ...mine], pairInputs(o));
	const touching = pairs.filter((c) => c.a.sourceFile === rel || c.b.sourceFile === rel);
	const { kept } = applyFilters(comparePairs(entities, touching, o), { knownDuplicates: o.knownDuplicates });
	const flat = flatten(dedupPairs(kept)).filter((m) => m.a.sourceFile === rel || m.b.sourceFile === rel);

	return descriptorsFor(flat, rel);
};

export {
	builtByThisVersion,
	comparePairs,
	corpusOf,
	ensure,
	entityRecords,
	findingsOfFile as findingsFor,
	findingsLive,
	fingerprintOf,
	openDb,
	pairInputs,
	resolveOptions,
	type Options,
};
