import { afterAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { extractEntities } = require("../dist/main.js");
const { renderHtmlParts, renderHtml, jsonChunks } = require("../dist/report/user-report/html/shell.js");
const { writeOverview } = require("../dist/report/user-report/index.js");
const { forgetIndexes } = require("@md-code/utils/node/index-cache");
const { rules } = require("../dist/index.js");
const { heapBudget, heapUsedMb, heapLimitMb, nearLimit, memoryLine, memorySink, reportMemory } = require(
	"@md-code/utils/node/memory",
);

const pluginDir = path.resolve(__dirname, "..");
const mainJs = path.join(pluginDir, "dist", "main.js");

// A marker the entity record carries exactly once: a property name, unique in the
// fixture. Counting it in the index file is counting how many times the entity's own
// text was written there.
const MARKER = "alphaMarkerOnlyOnce";

const SHAPE = [
	"export interface DupShape {",
	`  ${MARKER}: number;`,
	"  beta: string;",
	"  gamma: boolean;",
	"}",
	"",
].join("\n");

const roots: string[] = [];
const workspace = (): string => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "eu-memory-"));
	roots.push(root);
	for (const rel of ["packages/a", "packages/b"]) fs.mkdirSync(path.join(root, rel), { recursive: true });
	for (const rel of ["packages/a/one.ts", "packages/b/two.ts"]) fs.writeFileSync(path.join(root, rel), SHAPE);

	return root;
};

const indexPath = (root: string): string => path.join(root, ".turbo", "md-code", "file-index.jsonl");

const filesOf = (root: string) =>
	["packages/a/one.ts", "packages/b/two.ts"].map((rel) => ({ file: path.join(root, rel), rel }));

const configOf = (root: string, extra: Record<string, unknown> = {}) => ({
	root,
	index: indexPath(root),
	tsconfig: null,
	requireExported: false,
	...extra,
});

const recordsOf = (root: string): Array<Record<string, any>> =>
	fs
		.readFileSync(indexPath(root), "utf8")
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line));

afterAll(() => {
	for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

describe("the index holds each entity's text once", () => {
	it("writes one record per entity, and no copy of the text beside it", () => {
		const root = workspace();
		const entities = extractEntities(filesOf(root), configOf(root));
		expect(entities).toHaveLength(2);

		const index = fs.readFileSync(indexPath(root), "utf8");
		const occurrences = index.split(MARKER).length - 1;
		// Two entities, one copy of the shape each — not one per record, not one per
		// pair, not one per section.
		expect(occurrences).toBe(2);
		// And the records are the entity lists themselves: one per file, holding that
		// file's entities and nothing else.
		const stored = recordsOf(root)
			.map((entry) => entry.x?.entities?.facts)
			.filter((facts) => facts !== undefined);
		expect(stored).toHaveLength(2);
	});
});

describe("the page is written in pieces", () => {
	// A payload the size of a real report's: enough findings that one string holding
	// all of them is measurably bigger than any single record.
	const payload = () => ({
		meta: { repoName: "big" },
		findings: Array.from({ length: 4000 }, (_, i) => ({ id: `f${i}`, message: "x".repeat(200) })),
	});

	it("hands the payload over as many small parts, never as one page-sized string", () => {
		const data = payload();
		const chunks = [...jsonChunks(data)];
		// The bytes are the payload's bytes, exactly as `JSON.stringify` writes them.
		expect(chunks.join("")).toBe(JSON.stringify(data));
		// ...but no single piece is the whole report: 4000 findings, none of them bigger
		// than a record.
		expect(chunks.length).toBeGreaterThan(4000);
		const largest = chunks.reduce((max, chunk) => Math.max(max, chunk.length), 0);
		expect(largest).toBeLessThan(64 * 1024);

		// The page is those pieces, one escape each, around the constant asset.
		const parts = [...renderHtmlParts(data)];
		expect(parts.length).toBeGreaterThan(4000);
		expect(parts.join("")).toBe(renderHtml(data));
	});

	it("writes the same bytes to the file, descriptor by descriptor", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "eu-page-"));
		roots.push(root);
		const data = payload();
		const written = writeOverview(data, path.join(root, "page.html"));

		expect(fs.readFileSync(written.path, "utf8")).toBe(renderHtml(data));
		expect(written.bytes).toBeGreaterThan(1024 * 1024);
		// The page never goes through `writeFileSync`: asked for the whole document as a
		// string, the writer would hold a second copy of it (report/user-report/index.ts).
		const source = fs.readFileSync(path.join(pluginDir, "dist", "report", "user-report", "index.js"), "utf8");
		// The comment may name it; the code may not call it.
		expect(source).not.toContain("fs.writeFileSync(");
		expect(source).toContain("fs.writeSync(fd");
		expect(source).toContain("renderHtmlParts");
	});
});

describe("the memory budget", () => {
	it("turns a budget into the numbers a flush is measured against", () => {
		expect(heapBudget(512)).toBe(512);
		expect(heapBudget(null)).toBe(heapLimitMb());
		expect(heapBudget(0)).toBe(heapLimitMb());
		expect(heapBudget(-4)).toBe(heapLimitMb());
		expect(heapUsedMb()).toBeGreaterThan(0);
	});

	it("reaches the limit strictly above 80 % of the budget, and says so once", () => {
		expect(nearLimit({ usedMb: 800, limitMb: 1000 })).toBe(false);
		expect(nearLimit({ usedMb: 801, limitMb: 1000 })).toBe(true);
		expect(nearLimit({ usedMb: 900, limitMb: 1024 })).toBe(true);

		const lines: string[] = [];
		const sink = memorySink((text: string) => lines.push(text));
		const report = { usedMb: 411, limitMb: 512, tool: "entities-uniqueness", phase: "index", file: "a.ts" };
		expect(reportMemory({ ...report, counts: { entities: 3 } }, sink)).toContain("flushed at 411 MB of 512");
		// The same (phase, file) is one line, however many files follow it.
		expect(reportMemory({ ...report, counts: { entities: 4 } }, sink)).toBeNull();
		expect(lines).toHaveLength(1);
		expect(lines[0]).toBe("entities-uniqueness: flushed at 411 MB of 512 (index, a.ts) entities=3\n");
		expect(memoryLine({ ...report, file: null, counts: null })).toBe(
			"entities-uniqueness: flushed at 411 MB of 512 (index)\n",
		);
	});
});

describe("the budget as a rule option", () => {
	it("is declared in the schema, so a config can set it", () => {
		expect(rules["entities-uniqueness"].meta.schema[0].properties.memoryBudget).toEqual({ type: "number" });
	});
});

describe("the streaming index run", () => {
	const run = (root: string) => {
		// The budget is a rule option like any other: the config file names it, and the
		// CLI reads the same key the rule does.
		fs.writeFileSync(
			path.join(root, "md-code-entities-uniqueness.config.js"),
			"module.exports = { memoryBudget: 1 };\n",
		);
		const out = spawnSync(
			process.execPath,
			[mainJs, "--index-only", "--repo-root", ".", "--roots", "packages", "--index", indexPath(root)],
			{ cwd: root, encoding: "utf8", timeout: 240000 },
		);
		if (out.status !== 0) throw new Error(`exit ${out.status}: ${out.stderr}`);

		return `${out.stdout}${out.stderr}`;
	};

	it("finds what the full walk finds, and flushes when the budget says so", () => {
		const root = workspace();
		const cold = extractEntities(filesOf(root), configOf(root));
		forgetIndexes();
		fs.rmSync(indexPath(root), { force: true });

		// A 1 MB budget is under any real heap, so every phase boundary reports itself:
		// the line is the evidence that the near-limit branch runs, and the entities
		// afterwards are the evidence that it did not change a single fact.
		const output = run(root);
		expect(output).toContain("entities-uniqueness: flushed at");
		expect(output).toContain("(index");

		forgetIndexes();
		const warm = extractEntities(filesOf(root), configOf(root));
		expect(warm).toEqual(cold);
		expect(fs.readFileSync(indexPath(root), "utf8")).toContain(MARKER);
	});
});
