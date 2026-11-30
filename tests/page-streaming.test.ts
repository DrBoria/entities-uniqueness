import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createSpool } = require("../dist/match-spool.js");
const { collectStreamedData } = require("../dist/report/user-report/data/stream.js");
const { writeOverview } = require("../dist/report/user-report/index.js");
const { overviewFor, recordFile, recordMatch } = require("../dist/overview.js");

// THE PAGE IS ASSEMBLED FROM THE SPOOL, NOT FROM AN ARRAY IN MEMORY.
//
// Two things are asserted here, and they are the two things the corpus run needed:
//
//   1. `pairs` and `findings` are array-LIKES read one record at a time, and the writer
//      is never handed a string the size of the page. A page of thousands of pairs is
//      still written in pieces (the shell's `jsonChunks`), so no single write carries
//      more than a megabyte — the bundled report script aside, which is built once and
//      is under that limit too.
//   2. A rule run holds its scored pairs ON DISK (match-spool): the debounced write
//      finds them there, and `maxPairsPerFinding` drops what it drops without ever
//      having held the rest.

const roots: string[] = [];
const roots_ = (): string => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "eu-stream-"));
	roots.push(root);

	return root;
};

const SOURCE = ["export interface Alpha {", "  a: number;", "  b: string;", "  c: boolean;", "  d: Date;", "}", ""].join("\n");

const match = (i: number) => {
	const a = { name: `Alpha${i % 12}`, sourceFile: `f${i % 12}.ts`, line: 1, endLine: 6, kind: "interface" };
	const b = { name: `Alpha${(i + 1) % 12}`, sourceFile: `f${(i + 1) % 12}.ts`, line: 1, endLine: 6, kind: "interface" };

	return {
		a,
		b,
		confidence: 0.6,
		tier: "warn",
		reason: "same members",
		decision: { confidence: 0.6, tier: "warn", reason: "same members", weights: {}, signals: {}, contributions: {}, evidencing: [], shared: [] },
	};
};

// The same pair count, all from ONE entity — what `maxPairsPerFinding` counts.
const matchFromOneEntity = (j: number) => ({
	...match(0),
	b: { name: `Beta${j}`, sourceFile: `g${j}.ts`, line: 1, endLine: 6, kind: "interface" },
});

// A megabyte is the line we hold the payload to: the page may be far larger, one write
// may not. Both writers the report uses are counted — the streamed page goes through
// `writeSync`, and anything that regressed to a whole-string write would go through
// `writeFileSync`.
const biggestWrite = <T>(run: () => T): { bytes: number; result: T } => {
	const originalWrite = fs.writeSync;
	const originalFile = fs.writeFileSync;
	let biggest = 0;
	const measure = (chunk: unknown): void => {
		if (typeof chunk !== "string") return;
		biggest = Math.max(biggest, Buffer.byteLength(chunk));
	};
	(fs as any).writeSync = (...args: any[]) => {
		measure(args[1]);

		return originalWrite.apply(fs, args as any);
	};
	(fs as any).writeFileSync = (...args: any[]) => {
		measure(args[1]);

		return (originalFile as any).apply(fs, args);
	};
	try {
		return { bytes: biggest, result: run() };
	} finally {
		(fs as any).writeSync = originalWrite;
		(fs as any).writeFileSync = originalFile;
	}
};

afterAll(() => {
	for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

describe("the overview page is assembled from the match spool", () => {
	it("reads one record at a time and never writes the page as one string", () => {
		const root = roots_();
		const work = roots_();
		for (let i = 0; i < 12; i += 1) fs.writeFileSync(path.join(root, `f${i}.ts`), SOURCE);
		const spool = createSpool(path.join(work, "matches.jsonl"));
		const total = 1500;
		for (let i = 0; i < total; i += 1) spool.append(match(i));

		// THE COLLECTION: the payload's two big arrays are array-LIKES. An array of 1500
		// findings is what the corpus run could not hold; a `length` and an `at(i)` is.
		const data = collectStreamedData({
			spool,
			spoolDir: work,
			repoRoot: root,
			files: 12,
			entityCount: 12,
			config: {},
		});
		expect(Array.isArray(data.findings)).toBe(false);
		expect(Array.isArray(data.pairs)).toBe(false);
		expect(data.findings.length).toBe(total);
		expect(data.pairs.length).toBe(total);
		expect(data.stats.findings).toBe(total);
		expect(typeof data.findings.at(0).id).toBe("string");

		// THE WRITE: pieces only. The page below is several megabytes of JSON, so a
		// writer that still built it as one string would show up here as one huge write.
		const out = path.join(work, "overview.html");
		const { bytes, result } = biggestWrite(() => writeOverview(data, out));
		expect(result.bytes).toBeGreaterThan(4 * 1024 * 1024);
		expect(bytes).toBeLessThan(1024 * 1024);

		// Nothing is lost between the pieces: the last finding is in the file, and the
		// payload parses back out of it.
		const html = fs.readFileSync(out, "utf8");
		expect(html).toContain(data.findings.at(total - 1).id);
		const payload = html.slice(
			html.indexOf('<script type="application/json" id="utils-data">') + '<script type="application/json" id="utils-data">'.length,
			html.indexOf("</script>", html.indexOf('<script type="application/json" id="utils-data">')),
		);
		const parsed = JSON.parse(payload);
		expect(parsed.findings.length).toBe(total);
		expect(parsed.pairs.length).toBe(total);
		spool.remove();
	});

	it("keeps the scored pairs on disk and applies maxPairsPerFinding there", async () => {
		const root = roots_();
		fs.writeFileSync(path.join(root, "f0.ts"), SOURCE);
		const outPath = path.join(root, "overview.html");
		const bucket = overviewFor({ root, overviewPath: outPath, maxPairsPerFinding: 2, memoryBudget: 64 });
		expect(bucket).not.toBeNull();
		recordFile(bucket, "f0.ts", 1);
		// Six pairs, all from ONE entity: two are kept, four are counted as dropped.
		for (let i = 0; i < 6; i += 1) recordMatch(bucket, matchFromOneEntity(i));

		// THE PAIRS ARE ON DISK while the run is still going — the rule keeps a key per
		// pair and nothing else.
		expect(bucket.spool.count()).toBe(2);
		expect(fs.existsSync(bucket.spool.path)).toBe(true);
		expect(bucket.skippedByCap).toBe(4);

		// The debounced write (1 s) is the flush: it reads the spool back and states what
		// the cap dropped, rather than quietly showing two of six.
		await new Promise((resolve) => setTimeout(resolve, 1400));
		expect(fs.existsSync(outPath)).toBe(true);
		const html = fs.readFileSync(outPath, "utf8");
		expect(html).toContain("maxPairsPerFinding = 2");
		expect(html).toContain("4 pairs not shown");
	});
});
