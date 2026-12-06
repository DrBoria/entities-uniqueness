"use strict";

// Summary ribbon: every counter and every tile is a number of the run — the
// findings its eslint messages state, by kind and by tier, and the files it
// read. The page holds ONE row per finding, so its findings counter is the sum
// of the three kinds.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { createSummary } from "@md-code/entities-uniqueness/tests/Model/summary";
import { openReport, type MessageFinding, type ReportFixture } from "./fixture";

// One error-tier pair: the duplicate tile and the error tier have a number here.
const DUPLICATE = "Duplicates/duplicates/methods";
// Six extract pairs folded into one group: the group tile and the partial tile.
const GROUP = "Duplicates/groupOfDuplicates/methods";

/** How many findings of each kind, and of each tier, the messages state. */
const countsOf = (findings: readonly MessageFinding[]): { kinds: Record<string, number>; tiers: Record<string, number> } => {
	const kinds: Record<string, number> = {};
	const tiers: Record<string, number> = {};
	for (const finding of findings) {
		kinds[finding.kind] = (kinds[finding.kind] ?? 0) + 1;
		tiers[finding.tier] = (tiers[finding.tier] ?? 0) + 1;
	}

	return { kinds, tiers };
};

describe("summary ribbon", () => {
	let duplicate: ReportFixture;
	let group: ReportFixture;

	beforeAll(async () => {
		duplicate = await openReport(DUPLICATE);
		group = await openReport(GROUP);
	}, 400_000);

	afterAll(async () => {
		await duplicate?.close();
		await group?.close();
	});

	it("shows exactly the three ribbons: Summary, By folder, Findings", async () => {
		const tabs = await duplicate.page.tabs();

		expect(tabs.map((tab) => tab.key)).toEqual(["summary", "folders", "findings"]);
		expect(tabs.map((tab) => tab.label)).toEqual(["Summary", "By folder", "Findings"]);
	});

	it("names the tool and counts the files and entities of the run", async () => {
		const header = await duplicate.page.header();

		expect(header.tool).toBe("@md-code/entities-uniqueness");
		expect(header.files).toBe(2);
		expect(header.entities).toBeGreaterThan(0);
	});

	it("counters equal the counts of the eslint messages", async () => {
		const counters = await duplicate.page.counters();
		const { kinds, tiers } = countsOf(duplicate.findings);

		// One row per finding and one per group the run folded: the page states
		// what the messages state, nothing more.
		expect(counters.duplicates).toBe(kinds.duplicate ?? 0);
		expect(counters.partials).toBe(kinds.duplicatedPart ?? 0);
		expect(counters.groups).toBe(kinds.groupOfDuplicates ?? 0);
		expect(counters.findings).toBe(counters.duplicates + counters.partials + counters.groups);
		// One row per pair: the error tier counts the row once, not once per side.
		expect(counters.errors).toBe(tiers.error ?? 0);
		expect(counters.warnings).toBe(tiers.warning ?? 0);
		expect(counters.diff).toBe(counters.findings);
		await duplicate.page.screenshot("eu-summary-duplicate");
	});

	it("counts a folded group as one row, not as its pairs", async () => {
		const counters = await group.page.counters();
		const { kinds } = countsOf(group.findings);

		await group.page.openTab("findings");
		const rows = await createFindings(group.page).rows();

		expect(counters.groups).toBe(kinds.groupOfDuplicates ?? 0);
		expect(counters.partials).toBe(kinds.duplicatedPart ?? 0);
		expect(counters.duplicates).toBe(kinds.duplicate ?? 0);
		expect(counters.findings).toBe(rows.length);
		// The group is ONE row and its inner pairs are not rows of their own.
		expect(counters.findings).toBe((kinds.duplicatedPart ?? 0) + (kinds.groupOfDuplicates ?? 0));
	});

	it("splits every tile by tier and names its thresholds", async () => {
		await duplicate.page.openTab("summary");
		await group.page.openTab("summary");
		const duplicateTile = await createSummary(duplicate.page).tile("duplicate");
		const groupTile = await createSummary(group.page).tile("group");
		const partialTile = await createSummary(group.page).tile("partial");
		const { kinds } = countsOf(group.findings);

		expect(duplicateTile).not.toBeNull();
		expect(groupTile).not.toBeNull();
		expect(partialTile).not.toBeNull();
		if (duplicateTile === null || groupTile === null || partialTile === null) return;

		expect(duplicateTile.count).toBe(1);
		expect(duplicateTile.error).toBe(1);
		expect(duplicateTile.warning).toBe(0);
		expect(partialTile.count).toBe(kinds.duplicatedPart ?? 0);
		expect(groupTile.count).toBe(kinds.groupOfDuplicates ?? 0);
		for (const tile of [duplicateTile, groupTile, partialTile]) {
			expect(tile.error + tile.warning).toBe(tile.count);
		}
		// The eu defaults: a duplicate at 0.85.
		expect(duplicateTile.thresholdError).toBe("0.85");
	});
});
