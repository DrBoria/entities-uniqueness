// The EU thresholds test: one threshold decides. The sheet's findings are all
// errors, and the same run with the threshold raised above the sheet's highest
// confidence lists nothing at all — on the page and in the CLI.

import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import {
	cleanupPageRuns,
	runThresholdSheet,
} from "@md-code/entities-uniqueness/tests/Model/cli";
import { readFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { openReportPage } from "@md-code/entities-uniqueness/tests/Model/page";
import { readSummary } from "@md-code/entities-uniqueness/tests/Model/summary";

afterAll(cleanupPageRuns);

const SHEET_ID = "Duplicates/duplicates/methods/requesty-vs-unbound";
const RAISED_THRESHOLD = 1.01;

describe("entities-uniqueness report thresholds", () => {
	it("lists every finding as an error, and none at all above the highest confidence", async () => {
		const { baseline, raised } = await runThresholdSheet(SHEET_ID, {
			baselineHtmlName: "eu-threshold-baseline.html",
			raisedHtmlName: "eu-threshold-raised.html",
			threshold: RAISED_THRESHOLD,
		});

		const baselinePage = await openReportPage(baseline.htmlPath, baseline.workDir);
		const baselineRows = await readFindings(baselinePage.robot);
		await baselinePage.close();

		const raisedPage = await openReportPage(raised.htmlPath, raised.workDir);
		try {
			expect(baselineRows.length).toBeGreaterThan(0);
			expect(baseline.findings.length).toBeGreaterThan(0);

			// A finding is a finding: the run states every one of them as an error.
			expect(baselineRows.every((row) => row.severity === "error")).toBe(true);
			expect(baseline.findings.every((item) => item.severity === "error")).toBe(true);

			const summary = await readSummary(raisedPage.model);
			const raisedRows = await readFindings(raisedPage.robot);
			const rowIds = await raisedPage.model.findAll("finding-row");

			expect(raised.findings.length).toBe(0);
			expect(raisedRows.length).toBe(0);
			expect(rowIds.length).toBe(0);
			expect(summary.counters["findings"]).toBe(0);
		} finally {
			await raisedPage.close();
			rmSync(baseline.workDir, { recursive: true, force: true });
			rmSync(raised.workDir, { recursive: true, force: true });
		}
	});
});
