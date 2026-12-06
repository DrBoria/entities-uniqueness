"use strict";

// Findings, kind group — ONE row per group, the anchor on the left and every
// other member behind the switcher on the right.
//
// THE EXPECTATION IS THE REAL ESLINT OUTPUT AND THE REAL PAGE, and they are the
// page model's two sides: the message the rule prints and the page that very run
// wrote. The sheet's `expected.json` is not read here, the page's embedded
// payload never is, and the same suite is what runs on the stand.

import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { runReferenceSheet } from "@md-code/utils/testing/references";

import { parseGroupMessage } from "@md-code/sections/default/report/page-model/cli-message";
import { createCliModel } from "@md-code/sections/default/report/page-model/cli-model";
import type { ToolName } from "@md-code/sections/default/report/page-model/types";
import { factsOf, runBehaviour } from "@md-code/sections/default/report/tests/model/behaviour";
import { runCliContract } from "@md-code/sections/default/report/tests/model/contract";
import { openPageModel } from "@md-code/sections/default/report/tests/model/stand";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(testDir, "../..");
const references = path.join(testDir, "../references");
const workDir = mkdtempSync(path.join(tmpdir(), "md-code-entities-uniqueness-group-"));
const outDir = mkdtempSync(path.join(tmpdir(), "md-code-entities-uniqueness-group-pages-"));

symlinkSync(path.join(packageDir, "..", "..", "node_modules"), path.join(workDir, "node_modules"), "dir");
mkdirSync(outDir, { recursive: true });

afterAll(() => {
	rmSync(workDir, { recursive: true, force: true });
	rmSync(outDir, { recursive: true, force: true });
});

const TOOL: ToolName = "entities-uniqueness";
const SHEETS: readonly string[] = Object.freeze([
	"Duplicates/groupOfDuplicates/methods",
	"Duplicates/groupOfDuplicates/properties",
]);

for (const sheet of SHEETS) {
	const htmlPath = path.join(outDir, `${sheet.replace(/\//g, "-")}.html`);
	const run = await runReferenceSheet({
		sheetDir: path.join(references, sheet),
		workDir,
		eslintDir: path.join(packageDir, "node_modules/eslint"),
		configFile: path.join(testDir, "../sheet-eslint.config.cjs"),
		ruleOptions: [{ overviewPath: "overview.html" }],
		patterns: ["."],
		ruleId: "md-code-entities/entities-uniqueness",
		timeoutMs: 900_000,
		copyOut: [{ from: "overview.html", to: htmlPath }],
	});
	if (run.copiedOut["overview.html"] !== htmlPath) throw new Error(`the run wrote no page: ${run.stderr.slice(-2_000)}`);
	const stand = openPageModel(htmlPath);

	describe(sheet, () => {
		afterAll(async () => {
			await stand.close();
		});

		it("prints exactly ONE groupOfDuplicates message, naming every member", () => {
			const printed = run.messages
				.map((message) => `${message.path}:${String(message.line)}:${message.messageId ?? message.message}`)
				.join(", ");
			const groups = run.messages.filter((message) => message.messageId === "groupOfDuplicates");
			expect(groups, `the rule printed ${printed === "" ? "no message of the rule" : printed}`).toHaveLength(1);
			const message = groups[0]?.message ?? "";
			const parsed = parseGroupMessage(message);
			expect(parsed, `the message is not a group message: «${message}»`).not.toBeNull();
			expect(parsed?.members.length ?? 0, `the message lists ${String(parsed?.members.length ?? 0)} member(s)`).toBeGreaterThanOrEqual(2);
		});

		runCliContract(
			`${TOOL}: ${sheet} — cli ↔ browser`,
			() => createCliModel(run.messagesAsReport, TOOL),
			() => {
				stand.reset();

				return stand.model;
			},
		);

		const make = () => {
			stand.reset();

			return stand.model;
		};
		const outcome = factsOf(TOOL, run.messagesAsReport, make());
		if ("facts" in outcome) {
			runBehaviour(outcome.facts, make);
		} else {
			it("states the group on both sides", () => {
				throw new Error(outcome.missing);
			});
		}
	});
}
