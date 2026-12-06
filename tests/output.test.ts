import fs from "node:fs/promises";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runReferenceSheet } from "@md-code/utils/testing/references";
import type { SheetRun } from "@md-code/utils/testing/references";
import { afterAll, expect, it } from "vitest";

import { messagesOf, runEslint } from "./support/output/cli";
import { pairSignalsOf, REQUIRED_SIGNAL_KEYS, signalKeysOf } from "./support/output/page";
import { fingerprintIn, forgeRecordVersion, indexFileOf, versionOf } from "./support/output/record";

// ── WHAT A RUN LEAVES BEHIND ────────────────────────────────────────────────
//
// The page is the only optional artifact: `overviewPath` writes it (on every run,
// warm ones included), everything else writes nothing but the sqlite index. And the
// scope is ESLint's own answer: the files a project's config ignores are never
// read, and the index's fingerprint carries the tool's own version.
//
// The assertions are read from those rules, never copied from what a run printed.

const testDir = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(testDir, "..");
const workDir = freshWorkDir("md-code-entities-uniqueness-");

/** A fresh work folder, linked to the workspace's modules so a copied sheet config resolves its plugins. */
function freshWorkDir(prefix: string): string {
	const dir = mkdtempSync(path.join(tmpdir(), prefix));
	symlinkSync(path.join(packageDir, "..", "..", "node_modules"), path.join(dir, "node_modules"), "dir");

	return dir;
}

afterAll(() => {
	rmSync(workDir, { recursive: true, force: true });
});
const eslintScript = path.join(packageDir, "node_modules/eslint/bin/eslint.js");
const ruleConfig = path.join(testDir, "sheet-eslint.config.cjs");
const ruleId = "md-code-entities/entities-uniqueness";
const duplicateSheet = path.join(testDir, "references/Duplicates/duplicates/properties/same-shape");
const scopeSheet = path.join(testDir, "references/Index/scope-ignores");

const runSheet = (options: { sheetDir: string; ruleOptions?: readonly unknown[]; configFile?: string }): Promise<SheetRun> =>
	runReferenceSheet({
		sheetDir: options.sheetDir,
		workDir,
		eslintDir: path.join(packageDir, "node_modules/eslint"),
		configFile: options.configFile ?? ruleConfig,
		ruleOptions: options.ruleOptions,
		patterns: ["."],
		ruleId,
		timeoutMs: 900_000,
	});

/** The wrapper the reference runner writes: a plain export, or a function of the options. */
const wrapperOf = (ruleOptions: readonly unknown[]): string =>
	`const base = require("./sheet-eslint.config.cjs"); module.exports = typeof base === "function" ? base(${JSON.stringify(ruleOptions)}) : base;`;

/** The index this package's runs write inside a run folder. */
const indexFileIn = (runDir: string): string => indexFileOf(runDir, "entities-uniqueness", "entities.sqlite");

/** A run folder holding the sheet and a config that asks for the page. */
const prepareRun = async (runDir: string): Promise<void> => {
	await fs.cp(duplicateSheet, runDir, { recursive: true });
	await fs.copyFile(ruleConfig, path.join(runDir, "sheet-eslint.config.cjs"));
	await fs.writeFile(path.join(runDir, "eslint.config.cjs"), wrapperOf([{ overviewPath: "overview.html" }]), "utf8");
};

it("overviewPath writes the page and nothing else", async () => {
	const run = await runSheet({ sheetDir: duplicateSheet, ruleOptions: [{ overviewPath: "overview.html" }] });

	expect(run.artifacts).toContain("overview.html");
	expect(run.artifacts.filter((file) => file.includes("catalog"))).toEqual([]);
	expect(run.artifacts.filter((file) => file.startsWith("reports/"))).toEqual([]);
	expect(run.messages).toHaveLength(1);
}, 1_200_000);

it("no overviewPath writes no page and no JSON but the index", async () => {
	const run = await runSheet({ sheetDir: duplicateSheet });
	const outsideCache = (file: string): boolean =>
		(file.endsWith(".json") || file.endsWith(".html")) && !file.startsWith("node_modules/.cache/");

	expect(run.artifacts.filter((file) => file.endsWith(".html"))).toEqual([]);
	expect(run.artifacts.filter(outsideCache)).toEqual([]);
	expect(run.messages).toHaveLength(1);
}, 1_200_000);

it("a warm run with overviewPath writes the page again", async () => {
	const runDir = path.join(workDir, `warm-${Date.now()}`);
	const page = path.join(runDir, "overview.html");
	await prepareRun(runDir);
	try {
		const first = await runEslint({ eslintScript, cwd: runDir });
		expect(first.code).toBe(1);
		expect(existsSync(page)).toBe(true);
		// The cold messages are the answer the warm run must repeat, term for term.
		const cold = messagesOf(first.stdout).filter((row) => row.ruleId === ruleId);
		expect(cold.length).toBeGreaterThan(0);

		// Only the page is removed: the sources and the index are untouched, so the
		// second run has nothing to parse and must still write the page.
		await fs.rm(page);
		const second = await runEslint({ eslintScript, cwd: runDir });
		expect(second.code).toBe(1);
		expect(existsSync(page)).toBe(true);
		// The rule's streams carry ESLint's output only: no index progress line.
		expect(second.stderr).not.toMatch(/^index:/m);
		const warm = messagesOf(second.stdout).filter((row) => row.ruleId === ruleId);
		expect(warm).toEqual(cold);


		// The row the warm run answered from carries the whole decision.
		const stored = pairSignalsOf(path.join(runDir, "node_modules/.cache/md-code/entities-uniqueness/entities.sqlite"), "eu_pairs");
		expect(stored.length).toBeGreaterThan(0);
		for (const signals of stored) {
			const keys = signalKeysOf(signals);
			for (const key of REQUIRED_SIGNAL_KEYS) expect(keys).toContain(key);
		}
	} finally {
		await fs.rm(runDir, { recursive: true, force: true });
	}
}, 1_200_000);

it("scope: the project's own ignores decide what is linted", async () => {
	const ignored = await runSheet({ sheetDir: scopeSheet, configFile: path.join(scopeSheet, "ignored.config.cjs") });
	// `src/a.ts` and `canon-or-peer/b.ts` — nothing under `dist/` or `tests/`.
	expect(ignored.lintedFiles).toBe(2);
	expect(ignored.messages.filter((row) => row.path.startsWith("dist/") || row.path.startsWith("tests/"))).toEqual([]);

	const open = await runSheet({ sheetDir: scopeSheet, configFile: path.join(scopeSheet, "open.config.cjs") });
	// The same sources with the ignores removed: `dist/x.ts` and `tests/t.ts` join.
	expect(open.lintedFiles).toBe(4);
	expect(open.lintedFiles).toBeGreaterThan(ignored.lintedFiles);
}, 1_200_000);

it("the fingerprint carries the tool's own version and a warm run still writes the page", async () => {
	const runDir = path.join(workDir, `version-${Date.now()}`);
	const page = path.join(runDir, "overview.html");
	await prepareRun(runDir);
	try {
		const first = await runEslint({ eslintScript, cwd: runDir });
		expect(first.code).toBe(1);
		expect(fingerprintIn(indexFileIn(runDir)).startsWith(`${versionOf(packageDir)}:`)).toBe(true);

		// Nothing changed: the second run is the warm path, and it owes the page.
		const second = await runEslint({ eslintScript, cwd: runDir });
		expect(second.code).toBe(1);
		expect(second.stderr).not.toMatch(/^index:/m);
		expect(messagesOf(second.stdout).filter((row) => row.ruleId === ruleId)).toHaveLength(1);
		expect(existsSync(page)).toBe(true);
	} finally {
		await fs.rm(runDir, { recursive: true, force: true });
	}
}, 1_200_000);

it("re-parses every file when the record version changes", async () => {
	const runDir = path.join(workDir, `record-version-${Date.now()}`);
	await prepareRun(runDir);
	try {
		const first = await runEslint({ eslintScript, cwd: runDir });
		expect(first.code).toBe(1);
		const fingerprint = fingerprintIn(indexFileIn(runDir));

		// The index now claims a record shape this build does not parse. Not one source
		// changed, so only invalidating the stored facts puts every file back in the
		// build — and the rebuilt index states THIS build's record version again.
		forgeRecordVersion(indexFileIn(runDir), "0");
		const second = await runEslint({ eslintScript, cwd: runDir });
		expect(second.code).toBe(1);
		expect(fingerprintIn(indexFileIn(runDir))).toBe(fingerprint);
		expect(messagesOf(second.stdout).filter((row) => row.ruleId === ruleId)).toHaveLength(1);
	} finally {
		await fs.rm(runDir, { recursive: true, force: true });
	}
}, 1_200_000);
