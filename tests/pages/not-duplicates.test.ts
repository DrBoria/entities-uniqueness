"use strict";

// NOT_Duplicates: the sheets the rule must stay silent about. A silent run still
// produces a page — the page has to say "nothing", not invent a row.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { createSummary } from "@md-code/entities-uniqueness/tests/Model/summary";
import { openReport, type ReportFixture } from "./fixture";

// The same shape at 0.79: real, measured, and below the duplicate threshold.
const NEAR_MISS = "NOT_Duplicates/duplicates/methods";
// No shared member at all: nothing to report, nothing to fold.
const DISJOINT = "NOT_Duplicates/partials/structure";

describe("not duplicates", () => {
	let nearMiss: ReportFixture;
	let disjoint: ReportFixture;

	beforeAll(async () => {
		nearMiss = await openReport(NEAR_MISS);
		disjoint = await openReport(DISJOINT);
	}, 300_000);

	afterAll(async () => {
		await nearMiss?.close();
		await disjoint?.close();
	});

	it("reports nothing for a near miss even when it is filtered for", async () => {
		expect(nearMiss.report.findings).toEqual([]);
		expect(nearMiss.report.pairs.length).toBe(0);
		const findings = createFindings(nearMiss.page);
		await nearMiss.page.openTab("findings");
		await findings.openKind("duplicate");
		await findings.filter("TextEditor");
		expect(await findings.rows()).toEqual([]);

		await nearMiss.page.openTab("summary");
		// A zero read off a page that never rendered would prove nothing.
		expect(await createSummary(nearMiss.page).tileCount("duplicate")).toBe(0);
		const counters = await nearMiss.page.counters();
		expect(counters.findings).toBe(0);
		expect(counters.duplicates).toBe(0);
		expect(counters.partials).toBe(0);
		expect(counters.errors).toBe(0);
		expect(counters.warnings).toBe(0);
		await nearMiss.page.screenshot("eu-findings-duplicate-silent");
	});

	it("reports no partial where the two shapes share no member", async () => {
		expect(disjoint.report.findings).toEqual([]);
		const findings = createFindings(disjoint.page);
		await disjoint.page.openTab("findings");
		await findings.openKind("all");
		expect(await findings.rows()).toEqual([]);

		await disjoint.page.openTab("summary");
		expect(await createSummary(disjoint.page).tileCount("partial")).toBe(0);
		const counters = await disjoint.page.counters();
		expect(counters.findings).toBe(0);
		expect(counters.groups).toBe(0);
		expect(counters.partials).toBe(0);
		await disjoint.page.screenshot("eu-findings-partial-silent");
	});
});
