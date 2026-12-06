import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runReferenceSheet } from "@md-code/utils/testing/references";
import { afterAll, expect, it } from "vitest";

import { pageDataOf, visibleVocabulary, type PageData } from "./support/page/index";

// ── THE PAGE A RUN WRITES ───────────────────────────────────────────────────
//
// A black-box test: run a reference sheet through the real ESLint CLI with
// `overviewPath`, copy the page out, and read the page's own data section. The
// test never imports the rule, a finding or a React component.
//
// It states the contract every screen reads: the tabs, the three finding kinds,
// the one score (`S × C`) on every row, the counts the headline adds up to and
// the wording a reader is allowed to see.

const testDir = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(testDir, "..");
const workDir = freshWorkDir("md-code-entities-uniqueness-");
const outDir = mkdtempSync(path.join(tmpdir(), "md-code-entities-uniqueness-pages-"));

/** A fresh work folder, linked to the workspace's modules so a copied sheet config resolves its plugins. */
function freshWorkDir(prefix: string): string {
	const dir = mkdtempSync(path.join(tmpdir(), prefix));
	symlinkSync(path.join(packageDir, "..", "..", "node_modules"), path.join(dir, "node_modules"), "dir");

	return dir;
}

afterAll(() => {
	rmSync(workDir, { recursive: true, force: true });
	rmSync(outDir, { recursive: true, force: true });
});
const ruleConfig = path.join(testDir, "sheet-eslint.config.cjs");
const ruleId = "md-code-entities/entities-uniqueness";
const duplicateSheet = path.join(testDir, "references/Duplicates/duplicates/properties/same-shape");
const groupSheet = path.join(testDir, "references/Index/page-group");

/** Run one sheet and return the page's own source plus its parsed payload. */
const readPage = async (sheetDir: string, name: string): Promise<{ html: string; data: PageData }> => {
	mkdirSync(outDir, { recursive: true });
	const to = path.join(outDir, name);
	const run = await runReferenceSheet({
		sheetDir,
		workDir,
		eslintDir: path.join(packageDir, "node_modules/eslint"),
		configFile: ruleConfig,
		ruleOptions: [{ overviewPath: "overview.html" }],
		patterns: ["."],
		ruleId,
		timeoutMs: 900_000,
		copyOut: [{ from: "overview.html", to }],
	});
	if (run.copiedOut["overview.html"] !== to) throw new Error(`the run wrote no page: ${run.stderr}`);

	const html = readFileSync(to, "utf8");
	expect(html.startsWith("<!doctype html>")).toBe(true);

	return { html, data: pageDataOf(html) };
};

/** The contract every written page must keep. */
const expectPageContract = (html: string, data: PageData): void => {
	const tabs = data.meta?.tabs ?? [];
	const kinds = data.kinds;
	const stats = data.stats;

	// The three tabs, in reading order — and no retired tab among them.
	expect(tabs.map((tab) => tab.key)).toEqual(["summary", "folders", "findings"]);
	expect(tabs.map((tab) => tab.label)).toEqual(["Summary", "By folder", "Findings"]);
	for (const retired of ["Filtered", "Partials", "Group of duplicates", "Duplicates"]) {
		expect(tabs.map((tab) => tab.label)).not.toContain(retired);
	}

	// The three kinds, in reading order, and their counts add up to the headline.
	expect(kinds.map((kind) => kind.id)).toEqual(["duplicate", "groupOfDuplicates", "duplicatedPart"]);
	expect(kinds.map((kind) => kind.label)).toEqual(["Duplicates", "Group of duplicates", "Partials"]);
	expect(kinds.reduce((sum, kind) => sum + kind.count, 0)).toBe(stats.findings);
	// The headline number the page renders comes from those same counters.
	expect(html).toContain(`"findings":${stats.findings}`);

	// Every row prints the final score the engine's decision states, and no row
	// carries the old `confidence` field.
	for (const row of data.findings) {
		const decision = data.decisions?.[row.pairId ?? row.id];
		expect(decision).toBeDefined();
		expect(row.score).toBeCloseTo(decision?.score ?? Number.NaN, 9);
		expect(row).not.toHaveProperty("confidence");
		expect(row).not.toHaveProperty("clusterConfidence");
	}

	// A badge is a whole word, never a clipped one.
	for (const label of [...kinds.map((kind) => kind.label), ...data.findings.map((finding) => finding.label ?? "")]) {
		const trimmed = label.trim();
		expect(trimmed).not.toBe("Dupl");
		expect(trimmed).not.toBe("Grou");
	}

	// The visible vocabulary never says a retired word or a wrong count.
	const vocabulary = visibleVocabulary(data);
	for (const word of ["confidence", "normalized", "near-duplicate", "util(s)", "1 utils"]) {
		expect(vocabulary).not.toContain(word);
	}

	// The page's own wording — the shell, the inlined bundle and every message —
	// keeps the retired phrases out. A finding message is not an exception.
	const page = html.toLowerCase();
	for (const phrase of [
		"100% duplicate",
		"partial duplicate at that percent",
		"of the verdict",
		"near-duplicate",
		"normalized",
	]) {
		expect(page).not.toContain(phrase);
	}
	expect(page).not.toMatch(/cluster\s+weakest/);
	for (const finding of data.findings) {
		expect((finding.message ?? "").toLowerCase()).not.toMatch(/of the verdict|near-duplicate|normalized/);
	}

	// The summary states exactly four counters; the retired ones are gone.
	expect(Object.keys(stats).sort()).toEqual(["findings", "folders", "groups", "pairs"]);

	// The verdict model is embedded, and the page carries the word the panel prints.
	expect(typeof data.config?.threshold).toBe("number");
	expect(html).toContain("Verdict");
};

it("the page carries three tabs, three kinds and the verdict model", async () => {
	const { html, data } = await readPage(duplicateSheet, "entities-page.html");
	expectPageContract(html, data);
}, 1_200_000);

it("every listed group has three or more members", async () => {
	const { html, data } = await readPage(groupSheet, "entities-groups-page.html");
	expectPageContract(html, data);
	expect(data.groups.length).toBeGreaterThan(0);
	for (const group of data.groups) expect(group.count).toBeGreaterThanOrEqual(3);
}, 1_200_000);
