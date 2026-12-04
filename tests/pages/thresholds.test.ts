"use strict";

// Thresholds: the page states the numbers the user put in eslint.config and moves
// its rows when those numbers move. The pair below sits at 0.88, so raising
// `thresholds.error` above it turns the same duplicate into a warning — the kind
// does not change, the severity does.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { createSummary } from "@md-code/entities-uniqueness/tests/Model/summary";
import { openReport, type ReportFixture } from "./fixture";

const SHEET = "Duplicates/duplicates/methods";
const A = "RequestyHandler.ts#RequestyHandler";
const B = "UnboundHandler.ts#UnboundHandler";
const DEFAULT_ERROR = 0.85;
const RAISED_ERROR = 0.95;

describe("thresholds", () => {
	let before: ReportFixture;
	let after: ReportFixture;

	beforeAll(async () => {
		before = await openReport(SHEET, { thresholds: { error: DEFAULT_ERROR } });
		after = await openReport(SHEET, { thresholds: { error: RAISED_ERROR } });
	}, 400_000);

	afterAll(async () => {
		await before?.close();
		await after?.close();
	});

	it("names the thresholds it used on the tiles", async () => {
		await before.page.openTab("summary");
		await after.page.openTab("summary");

		expect((await createSummary(before.page).thresholds()).error).toBe(DEFAULT_ERROR.toFixed(2));
		expect((await createSummary(after.page).thresholds()).error).toBe(RAISED_ERROR.toFixed(2));
	});

	it("raising the error threshold keeps the kind and lowers the severity", async () => {
		await before.page.openTab("findings");
		await after.page.openTab("findings");
		const duplicateBefore = await createFindings(before.page).row(A, B);
		const warningAfter = await createFindings(after.page).row(A, B);

		expect(duplicateBefore?.kind).toBe("duplicate");
		expect(warningAfter?.kind).toBe("duplicate");
		expect(duplicateBefore?.tier).toBe("error");
		expect(warningAfter?.tier).toBe("warning");
		expect(warningAfter?.confidence).toBe(duplicateBefore?.confidence);
	});

	it("moves the tier counters and leaves the kinds alone", async () => {
		await before.page.openTab("summary");
		await after.page.openTab("summary");
		const countersBefore = await before.page.counters();
		const countersAfter = await after.page.counters();

		expect(countersAfter.findings).toBe(countersBefore.findings);
		expect(countersAfter.duplicates).toBe(countersBefore.duplicates);
		expect(countersAfter.partials).toBe(countersBefore.partials);
		expect(countersAfter.groups).toBe(countersBefore.groups);
		// Both sides of the pair cross the raised threshold: every error becomes a warning.
		expect(countersAfter.errors).toBe(0);
		expect(countersBefore.warnings).toBe(0);
		expect(countersAfter.warnings).toBeGreaterThan(0);
		await after.page.screenshot("eu-summary-thresholds-raised");
	});
});
