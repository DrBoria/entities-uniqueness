"use strict";

// Summary ribbon: every counter and every tile is a number the run produced — the
// pairs the catalog states (by tier), the groups it folded, and the files it
// read. The page holds ONE row per pair, so its findings counter is pairs +
// groups; the CLI prints a message per entity side, which is why its message
// count is never compared directly with a row count.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { groupsOfCatalog } from "@md-code/utils/tests";
import { createFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { createSummary } from "@md-code/entities-uniqueness/tests/Model/summary";
import { openReport, type ReportFixture } from "./fixture";

// One error-tier pair: the duplicate tile and the error tier have a number here.
const DUPLICATE = "Duplicates/duplicates/methods";
// Six extract pairs folded into one group: the group tile and the partial tile.
const GROUP = "Duplicates/groupOfDuplicates/methods";

const tiersOf = (catalog: unknown): Record<string, number> => {
	const matches = (catalog as { matches?: { tier?: string }[] } | null)?.matches ?? [];
	const tiers: Record<string, number> = {};
	for (const match of matches) {
		const tier = match.tier ?? "none";
		tiers[tier] = (tiers[tier] ?? 0) + 1;
	}

	return tiers;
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

	it("counters equal the CLI counts", async () => {
		const counters = await duplicate.page.counters();
		const tiers = tiersOf(duplicate.run.catalog);
const groups = groupsOfCatalog(duplicate.run.catalog, ["groupsOfDuplicates"]);

		// One row per pair and one per group the run folded, even when a group is
		// the pair itself: the page states what the catalog states, nothing more.
		expect(counters.duplicates).toBe(tiers.error ?? 0);
		expect(counters.partials).toBe(tiers.extract ?? 0);
		expect(counters.groups).toBe(groups.length);
		expect(counters.findings).toBe(counters.duplicates + counters.partials + counters.groups);
		// One row per pair: the error tier counts the row once, not once per side.
		expect(counters.errors).toBe(1);
		expect(counters.warnings).toBe(0);
		expect(counters.diff).toBe(counters.findings);
		await duplicate.page.screenshot("eu-summary-duplicate");
	});

	it("counts a folded group and its pairs on the second sheet", async () => {
		const counters = await group.page.counters();
		const matches = (group.run.catalog as { matches?: { kind?: string }[] } | null)?.matches ?? [];
		const duplicates = matches.filter((match) => match.kind === "duplicate").length;
		const partials = matches.filter((match) => match.kind === "partial").length;
const groups = groupsOfCatalog(group.run.catalog, ["groupsOfDuplicates"]);

		await group.page.openTab("findings");
		const rows = await createFindings(group.page).rows();

		expect(counters.groups).toBe(groups.length);
		expect(counters.partials).toBe(partials);
		expect(counters.duplicates).toBe(duplicates);
		expect(counters.findings).toBe(rows.length);
		expect(counters.findings).toBe(partials + duplicates + groups.length);
	});

	it("splits every tile by tier and names its thresholds", async () => {
		await duplicate.page.openTab("summary");
		await group.page.openTab("summary");
		const duplicateTile = await createSummary(duplicate.page).tile("duplicate");
		const groupTile = await createSummary(group.page).tile("group");
		const partialTile = await createSummary(group.page).tile("partial");

		expect(duplicateTile).not.toBeNull();
		expect(groupTile).not.toBeNull();
		expect(partialTile).not.toBeNull();
		if (duplicateTile === null || groupTile === null || partialTile === null) return;

		expect(duplicateTile.count).toBe(1);
		expect(duplicateTile.error).toBe(1);
		expect(duplicateTile.warning).toBe(0);
		expect(partialTile.count).toBe(tiersOf(group.run.catalog).extract ?? 0);
			expect(groupTile.count).toBe(groupsOfCatalog(group.run.catalog, ["groupsOfDuplicates"]).length);
		for (const tile of [duplicateTile, groupTile, partialTile]) {
			expect(tile.error + tile.warning).toBe(tile.count);
		}
		// The eu defaults: a duplicate at 0.85.
		expect(duplicateTile.thresholdError).toBe("0.85");
	});
});
