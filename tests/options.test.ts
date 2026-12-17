import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runReferenceSheet } from "@md-code/utils/testing/references";
import type { SheetMessage, SheetRun } from "@md-code/utils/testing/references";
import { afterAll, expect, it } from "vitest";

// ── THE OPTIONS REACH THE VERDICT ──────────────────────────────────────────
//
// One black box: the same reference sheet through the same runner and the same
// config file, with one option per test. `Duplicates/duplicates/properties/
// same-shape` is a duplicate with the defaults, so every change below is read
// against that one baseline run: a cut above the score silences it, a cut below
// keeps it, and a deeper confidence or weight shifts the score the message
// prints.
//
// The expectations are the model's (higher / lower / present / absent), not a
// number copied from one engine run.

const testDir = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(testDir, "..");
const workDir = freshWorkDir("md-code-entities-uniqueness-");
const sheetDir = path.join(testDir, "references/Duplicates/duplicates/properties/same-shape");

/** A fresh work folder, linked to the workspace's modules so a copied sheet config resolves its plugins. */
function freshWorkDir(prefix: string): string {
	const dir = mkdtempSync(path.join(tmpdir(), prefix));
	symlinkSync(path.join(packageDir, "..", "..", "node_modules"), path.join(dir, "node_modules"), "dir");

	return dir;
}

afterAll(() => {
	rmSync(workDir, { recursive: true, force: true });
});

const runSheet = (ruleOptions?: readonly unknown[]): Promise<SheetRun> =>
	runReferenceSheet({
		sheetDir,
		workDir,
		eslintDir: path.join(packageDir, "node_modules/eslint"),
		configFile: path.join(testDir, "sheet-eslint.config.cjs"),
		ruleOptions,
		patterns: ["."],
		ruleId: "md-code-entities/entities-uniqueness",
		timeoutMs: 900_000,
	});

// The sheet runs once with the defaults; every relative claim is read against it.
let defaults: Promise<SheetRun> | undefined;
const baseline = (): Promise<SheetRun> => (defaults ??= runSheet());

const SCORE = /score (\d+\.\d+)/;
const PROPERTIES = /properties (\d+\.\d+)/;

const numberIn = (messages: readonly SheetMessage[], pattern: RegExp): number => {
	const text = messages[0]?.message ?? "";
	const found = pattern.exec(text);
	if (found === null) throw new Error(`the message names no ${String(pattern)}: ${text}`);

	return Number(found[1]);
};

it("decision.threshold 0.99 silences a duplicate the defaults report", async () => {
	const base = await baseline();
	const run = await runSheet([{ decision: { threshold: 0.99 } }]);

	expect(base.messages).toHaveLength(1);
	expect(run.messages).toEqual([]);
}, 1_200_000);

it("decision.threshold 0.01 keeps the duplicate", async () => {
	const run = await runSheet([{ decision: { threshold: 0.01 } }]);

	expect(run.messages).toHaveLength(1);
}, 1_200_000);

it("confidence.m 50 alone lowers the score below the default cut", async () => {
	const base = await baseline();
	// Volume is `mass / (mass + m)`: a larger m means less confidence per unit of
	// evidence, so the same pair falls under the unchanged 0.5 cut.
	const alone = await runSheet([{ confidence: { m: 50 } }]);
	expect(alone.messages).toEqual([]);
	// The number itself, with the cut opened only far enough to print it.
	const opened = await runSheet([{ confidence: { m: 50 }, decision: { threshold: 0.01 } }]);
	expect(opened.messages).toHaveLength(1);
	expect(numberIn(opened.messages, SCORE)).toBeLessThan(numberIn(base.messages, SCORE));
}, 1_200_000);

it("confidence.m 0 alone raises the score", async () => {
	const base = await baseline();
	const run = await runSheet([{ confidence: { m: 0 } }]);

	expect(run.messages).toHaveLength(1);
	expect(numberIn(run.messages, SCORE)).toBeGreaterThan(numberIn(base.messages, SCORE));
}, 1_200_000);

it("one properties rule weight alone changes the score without failing the run", async () => {
	// Both runs state the same opened cut, so the ONLY difference between them is
	// the rule weight: a lower evidence weight is less mass behind the same
	// similarity, so confidence and the score fall.
	const base = await runSheet([{ decision: { threshold: 0.01 } }]);
	const run = await runSheet([
		{
			decision: { threshold: 0.01 },
			categories: { properties: { rules: { "properties.propertyType": { scoreWeight: 0.05, evidenceWeight: 0.05 } } } },
		},
	]);

	expect(run.messages).toHaveLength(1);
	expect(numberIn(run.messages, SCORE)).toBeLessThan(numberIn(base.messages, SCORE));
	// Every property type of this sheet agrees, so the RAW score is the same in both
	// runs — but the penalty is paid per category (`raw × validity × volume(mass)`),
	// and a lower evidence weight is less mass: the category itself falls below its
	// ceiling. (It used to stay at 1.00 whatever the evidence — that was the defect.)
	expect(numberIn(run.messages, PROPERTIES)).toBeLessThan(1);
	expect(numberIn(run.messages, PROPERTIES)).toBeLessThan(numberIn(base.messages, PROPERTIES));
}, 1_200_000);

it("one category weight alone does not fail the run", async () => {
	const run = await runSheet([{ categories: { properties: { weight: 0.9 } } }]);

	expect(run.messages).toHaveLength(1);
}, 1_200_000);

it("properties category weight is read by the verdict: heavier raises, zero removes", async () => {
	const base = await baseline();
	// `properties` is this sheet's heaviest category and agrees perfectly (1.00),
	// so raising its weight above the default must RAISE the printed score.
	const heavier = await runSheet([{ categories: { properties: { weight: 0.9 } } }]);
	expect(heavier.messages).toHaveLength(1);
	expect(numberIn(heavier.messages, SCORE)).toBeGreaterThan(numberIn(base.messages, SCORE));
	// With `properties` at 0 the remaining categories cannot reach the 0.5 cut on a
	// pair whose evidence is almost entirely the shared shape: the finding is gone.
	const removed = await runSheet([{ categories: { properties: { weight: 0 } } }]);
	expect(removed.messages).toEqual([]);
}, 1_200_000);

it("a typo in the options is a config error", async () => {
	let message = "";
	try {
		await runSheet([{ decision: { treshold: 0.5 } }]);
	} catch (error) {
		message = error instanceof Error ? error.message : String(error);
	}
	// The strict option schema refuses the run before the rule starts; ESLint's
	// own message names the unknown key, so the user still learns what to fix.
	expect(message).toMatch(/treshold/);
}, 1_200_000);

it("concurrency and memory are accepted as rule options", async () => {
	const base = await baseline();
	const run = await runSheet([
		{ concurrency: { normalizeWorkers: 1, matchWorkers: 1 }, memory: { budgetMb: 2048 } },
	]);

	expect(base.messages.length).toBeGreaterThan(0);
	expect(run.messages).toHaveLength(base.messages.length);
}, 1_200_000);
