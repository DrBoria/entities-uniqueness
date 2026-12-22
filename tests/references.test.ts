// Reference sheets of the EU product: every sheet folder with an `expected.json`
// is one black-box case — the real rule runs over a copy of the folder through
// the ESLint CLI and the printed messages are held against the sheet.

import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import {
	diffSheet,
	listReferenceSheets,
	readSheetExpectation,
	readSheetRerun,
	ruleIdsOf,
	runReferenceSheet,
	writeReferenceConfig,
} from "@md-code/utils/testing/references";
import type { SheetExpectation, SheetMessage } from "@md-code/utils/testing/references";

const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));
const REFERENCES_DIR = path.join(PACKAGE_DIR, "tests");
const ESLINT_DIR = path.dirname(createRequire(import.meta.url).resolve("eslint/package.json"));

const RULE_ID = "md/entities-uniqueness";

// Every sheet runs the product's default policy: the weights and the threshold are
// the rule's own numbers, not a per-sheet override.
const CONFIG = writeReferenceConfig({
	fileName: "reference-eslint-default.cjs",
	pluginModule: "@md-code/entities-uniqueness",
	pluginExport: "euPlugin",
	ruleId: RULE_ID,
	ruleName: "entities-uniqueness",
	ruleOptions: [{ reportHtmlPath: "report.html" }],
	files: ["**/*.ts", "**/*.tsx"],
	settings: {
		memory: { budgetMb: 1024, batchSize: 200 },
		concurrency: { normalizeWorkers: 1, matchWorkers: 1, rescheduleEvery: 20 },
	},
});

afterAll(() => {
	rmSync(path.dirname(CONFIG), { recursive: true, force: true });
});

const SHEETS = listReferenceSheets(REFERENCES_DIR);

/** Hold one pass against the sheet: nothing missing, nothing extra, no field disagrees. */
const expectPass = (messages: readonly SheetMessage[], expected: readonly SheetExpectation[], id: string): void => {
	const diff = diffSheet({ messages }, expected);
	expect(diff.missing, `missing at ${id}`).toEqual([]);
	expect(diff.unexpected, `unexpected at ${id}`).toEqual([]);
	expect(diff.severityMismatch, `severity at ${id}`).toEqual([]);
	expect(diff.confidenceMismatch, `confidence at ${id}`).toEqual([]);
	expect(diff.members, `group members at ${id}`).toEqual([]);
	expect(diff.ok, `sheet ${id}`).toBe(true);
};

describe("entities-uniqueness references", () => {
	for (const sheet of SHEETS) {
		it(sheet.id, async () => {
			const expected = readSheetExpectation(sheet.dir);
			const rerun = readSheetRerun(sheet.dir);
			const run = await runReferenceSheet({
				sheetDir: sheet.dir,
				eslintDir: ESLINT_DIR,
				configFile: CONFIG,
				patterns: ["."],
				ruleId: ruleIdsOf(expected, RULE_ID),
				timeoutMs: 120_000,
				...(rerun === null ? {} : { rerun }),
			});

			expect(run.timedOut, "the linter timed out").toBe(false);
			expect(run.stderr, "the rule printed a failure on stderr").toBe("");
			expect(run.otherRuleMessages, "messages of other rules were printed").toBe(0);
			expectPass(run.messages, expected, sheet.id);
			if (run.rerun !== null) {
				expect(run.rerun.timedOut, "the second pass timed out").toBe(false);
				expect(run.rerun.stderr, "the second pass printed a failure on stderr").toBe("");
				expect(run.rerun.otherRuleMessages, "the second pass printed other rules").toBe(0);
				expect(run.rerun.messages, `the second pass reports the same findings at ${sheet.id}`).toEqual(run.messages);
				expectPass(run.rerun.messages, expected, `${sheet.id} (second pass)`);
			}
		}, 120_000);
	}
});
