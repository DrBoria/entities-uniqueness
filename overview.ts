"use strict";

// The overview file, written BY THE RULE.
//
// A lint run visits every file once, calling the rule's `create()` per file, so
// the rule has no "end of run" hook of its own. Findings are therefore SPOOLED
// (match-spool.ts): one JSON line per scored pair, on disk, and the page is
// written on the way out from a process exit hook: one debounced write while the
// run continues, one final write on exit. That is what lets `pnpm lint:overview`
// name the file in the ESLint config and get it, with no separate step, without
// the run holding every pair it scored — the heap cost of the collection is one
// pair, and of the write one record read back from the spool.
//
// The page is the SAME self-contained HTML the CLI's `--overview` writes; the
// CLI stays a manual entry point (the rule is the pipeline one).
//
// The write is atomic (temp file in the same folder, then rename): a reader
// opening the page mid-write — or a second run replacing it — never sees half a
// document.

import * as os from "node:os";
import * as path from "node:path";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { heapBudget, heapUsedMb, nearLimit, reportMemory } from "@md-code/utils/node/memory";
import { createSpool } from "./match-spool";

// The report layer (and with it the compiled React bundle it inlines) is loaded
// only when a page is actually written: a plain `pnpm lint` never pays for it.
const lazyRequire = createRequire(__filename);

// A place in the source. `endLine` is what the page draws the pair's range from:
// an entity is a block, not the one line its declaration starts on.
type Entity = { name?: string; sourceFile?: string; line?: number; endLine?: number; kind?: string; framework?: string | null };

// One matched pair. Entities compares SYMMETRICALLY (`a`/`b`, no canonical
// side), and the rule keeps the pair's own numbers: the confidence the match
// scored, the verdict tier and the reason sentence — plus the `decision` the
// engine returned, which is the only place the per-signal scores, the resolved
// weights and each signal's share of the verdict exist. Without it the page can
// only print placeholders (0% × 0.00) for a pair that DID score.
type Decision = {
	confidence?: number | null;
	tier?: string | null;
	reason?: string | null;
	weights?: Record<string, number>;
	signals?: Record<string, unknown>;
	contributions?: Record<string, number>;
	thresholds?: Record<string, number>;
	evidencing?: string[];
	shared?: unknown[];
};
type Match = {
	a: Entity;
	b: Entity;
	confidence?: number;
	tier?: string;
	reason?: string;
	decision?: Decision;
};

type Bucket = {
	repoRoot: string;
	outPath: string;
	config: Record<string, unknown>;
	files: Set<string>;
	// Every scored pair, on disk: the run keeps the keys it has already spooled,
	// never the pairs.
	spool: ReturnType<typeof createSpool>;
	// Where the page's findings and pairs are serialized, per write.
	workDir: string;
	seen: Set<string>;
	// Pairs kept per leading entity, for `maxPairsPerFinding` (0 = no limit).
	perEntity: Map<string, number>;
	skippedByCap: number;
	entityCount: number;
	timer: ReturnType<typeof setTimeout> | null;
	dirty: boolean;
};

// The identity of an entity, and of a pair: the report layer looks entities up
// by `path#name`, and a pair is the two of them.
const entityKey = (item: Entity | null | undefined): string => `${item?.sourceFile ?? ""}#${item?.name ?? ""}`;

const buckets = new Map<string, Bucket>();
let exitHookInstalled = false;
// How often a spooling run looks at the heap. By then the pairs ARE on disk, so
// the checkpoint is a sentence about the run, not a rescue: it says where the run
// is while the page it is still collecting has a size the process never holds.
const CHECK_EVERY = 2000;

// The decision the page reads its numbers from. A match recorded without one still
// scored somewhere (`recordMatch` fills it in for the rule's own matches), so the
// fallback states what the match itself knew.
const decisionOf = (match: Match): Decision =>
	match.decision ?? {
		confidence: match.confidence ?? null,
		tier: match.tier ?? null,
		reason: match.reason ?? null,
		weights: {},
		signals: {},
		contributions: {},
		evidencing: [],
		shared: [],
	};

const writeBucket = (bucket: Bucket, final = false): void => {
	// The report layer collects FROM THE SPOOL — the ONE payload shape the rule and
	// the CLI share, except that the page's two big arrays are read back one record
	// at a time (report/user-report/data/stream). The `decision` travels with every
	// match, so the page states the numbers the pair actually scored.
	const { collectStreamedData } = lazyRequire("./report/user-report/data/stream");
	const { writeOverview } = lazyRequire("./report/user-report");
	const data = collectStreamedData({
		spool: bucket.spool,
		spoolDir: bucket.workDir,
		repoRoot: bucket.repoRoot,
		files: bucket.files.size,
		entityCount: bucket.entityCount,
		config: bucket.config,
		catalogPath: path.resolve(bucket.repoRoot, String(bucket.config.exportPath ?? "")),
		// What the run chose not to show is STATED: a page that silently dropped
		// pairs would read as "there were none".
		notices: bucket.skippedByCap
			? [`${bucket.skippedByCap} pairs not shown: maxPairsPerFinding = ${String(bucket.config.maxPairsPerFinding)}`]
			: [],
	});
	const temp = `${bucket.outPath}.tmp`;
	writeOverview(data, temp);
	fs.renameSync(temp, bucket.outPath);
	bucket.dirty = false;
	if (final) {
		// The run is over: the spool has been read for the last time, and the keys it
		// was deduplicated against are of no use to anyone.
		bucket.spool.remove();
		bucket.seen.clear();
		bucket.perEntity.clear();
		fs.rmSync(bucket.workDir, { recursive: true, force: true });
	}
};

const flushReports = (final = false): void => {
	for (const bucket of buckets.values()) {
		if (!bucket.dirty && !final) continue;
		try {
			writeBucket(bucket, final);
		} catch (error) {
			// A page is a convenience — it must not break the lint — but a SILENT
			// failure leaves the previous file in place looking up to date, so the
			// reason is stated.
			const message = error instanceof Error ? error.message : String(error);
			process.stderr.write(`[entities-uniqueness] could not write ${bucket.outPath}: ${message}\n`);
		}
	}
};

const installExitHook = (): void => {
	if (exitHookInstalled) return;
	exitHookInstalled = true;
	// Unconditional: the debounced write may already have run mid-lint, and
	// skipping this one would leave the last files' findings out of the page.
	process.once("exit", () => {
		for (const bucket of buckets.values()) bucket.dirty = true;
		flushReports(true);
	});
};

const newBucket = (config: Bucket["config"], outPath: string): Bucket => {
	// A directory of its own for this run's spools: the scored pairs are this run's
	// own, nothing the page names points into it, and it is removed with the last
	// write of the run.
	const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "entities-uniqueness-page-"));
	const bucket: Bucket = {
		repoRoot: String(config.root ?? ""),
		outPath,
		config,
		files: new Set(),
		spool: createSpool(path.join(workDir, "matches.jsonl")),
		workDir,
		seen: new Set(),
		perEntity: new Map(),
		skippedByCap: 0,
		entityCount: 0,
		timer: null,
		dirty: false,
	};
	buckets.set(`${bucket.repoRoot}\u0000${outPath}`, bucket);
	installExitHook();

	return bucket;
};

// The bucket for this run's output path, or null when the run did not ask for a
// page (`overviewPath` unset — the plain `pnpm lint` case).
const overviewFor = (config: { root?: string; overviewPath?: string | null } & Record<string, unknown>): Bucket | null => {
	if (!config || !config.overviewPath) return null;
	const repoRoot = String(config.root ?? "");
	const outPath = path.resolve(repoRoot, config.overviewPath);

	return buckets.get(`${repoRoot}\u0000${outPath}`) ?? newBucket(config, outPath);
};

// One linted file, whether or not it found anything: "files scanned" and the
// catalog size are the run's numbers, not one file's, and the page states them
// in its header.
const recordFile = (bucket: Bucket | null, relPath: string, entities: number): void => {
	if (!bucket) return;
	bucket.files.add(relPath);
	if (entities > bucket.entityCount) bucket.entityCount = entities;
	bucket.dirty = true;
};

// One matched pair, as one line of the run's spool. The same pair can be reached
// from both of its sides (each file is linted in turn), so the keys already
// spooled are remembered — a repeat costs its key, never its pair.
//
// `maxPairsPerFinding` (config, default 0 = no limit) caps how many pairs one
// entity may contribute: an entity with thousands of counterparts turns the page
// into thousands of diffs of one shape, and a corpus run needs to bound that.
// What is dropped is counted, and said in the page's notices.
const recordMatch = (bucket: Bucket | null, match: Match): void => {
	if (!bucket) return;
	const key = `${entityKey(match.a)}=>${entityKey(match.b)}`;
	if (bucket.seen.has(key)) return;
	const side = entityKey(match.a);
	const cap = Number(bucket.config.maxPairsPerFinding ?? 0);
	if (cap > 0 && (bucket.perEntity.get(side) ?? 0) >= cap) {
		bucket.skippedByCap += 1;

		return;
	}
	bucket.seen.add(key);
	bucket.perEntity.set(side, (bucket.perEntity.get(side) ?? 0) + 1);
	bucket.spool.append({
		a: match.a,
		b: match.b,
		confidence: match.confidence,
		tier: match.tier,
		reason: match.reason,
		decision: decisionOf(match),
	});
	// THE CHECKPOINT: the pairs are already on disk, so a run close to its budget says
	// so (one stderr line per phase, utils/node/memory) and goes on — there is nothing
	// left in the heap for it to settle.
	if (bucket.spool.count() % CHECK_EVERY === 0) {
		const numbers = { usedMb: heapUsedMb(), limitMb: heapBudget(Number(bucket.config.memoryBudget ?? 0)) };
		if (nearLimit(numbers))
			reportMemory({
				tool: "entities-uniqueness",
				phase: "matches",
				...numbers,
				counts: { pairs: bucket.spool.count(), skipped: bucket.skippedByCap },
			});
	}
	bucket.dirty = true;
	if (bucket.timer) clearTimeout(bucket.timer);
	bucket.timer = setTimeout(() => {
		bucket.timer = null;
		flushReports();
	}, 1000);
	// The debounced write must never keep a finished lint run alive.
	if (typeof bucket.timer.unref === "function") bucket.timer.unref();
};

export { overviewFor, recordFile, recordMatch };
