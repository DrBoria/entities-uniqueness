"use strict";

// Findings, kind group: one row per group of the catalog, with the canonical
// entity on the left and every other member switchable on the right.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { groupsOfCatalog } from "@md-code/utils/tests";
import { createFindingsGroup } from "@md-code/entities-uniqueness/tests/Model/findings-group";
import { createFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { createPairPanel } from "@md-code/entities-uniqueness/tests/Model/pair-panel";
import { openReport, type ReportFixture } from "./fixture";

const SHEET = "Duplicates/groupOfDuplicates/methods";

// The confidences of the pairs the canonical entity itself takes part in: those
// are the columns a reader can switch to, so the group row states their weakest one.
type MatchSide = { sourceFile?: string; path?: string; name?: string };
type CatalogMatch = { a?: MatchSide; b?: MatchSide; confidence?: number };

const canonicalConfidences = (catalog: unknown, canonical: string): number[] => {
	const matches = (catalog as { matches?: CatalogMatch[] }).matches ?? [];
	const key = (side: MatchSide | undefined): string => `${side?.sourceFile ?? side?.path ?? ""}#${side?.name ?? ""}`;
	const values: number[] = [];
	for (const match of matches) {
		if (![key(match.a), key(match.b)].includes(canonical)) continue;
		if (typeof match.confidence === "number") values.push(match.confidence);
	}

	return values;
};

describe("findings, group", () => {
	let fixture: ReportFixture;
	let findings: ReturnType<typeof createFindings>;
	let groupView: ReturnType<typeof createFindingsGroup>;

	beforeAll(async () => {
		fixture = await openReport(SHEET);
		findings = createFindings(fixture.page);
		groupView = createFindingsGroup(fixture.page, findings, createPairPanel(fixture.page));
	}, 240_000);

	afterAll(async () => {
		await fixture?.close();
	});

	it("shows one row per group of the catalog", async () => {
			const groups = groupsOfCatalog(fixture.run.catalog, ["groupsOfDuplicates"]);
		expect(groups.length).toBeGreaterThan(0);
		await fixture.page.openTab("findings");
		await findings.openKind("group");
		const rows = await findings.rowsOfKind("group");

		expect(rows.length).toBe(groups.length);
		for (const [index, row] of rows.entries()) {
			const group = groups[index];
			if (group === undefined) continue;
			const canonical = group.canonical ?? group.members[0] ?? "";
			expect(row.kind).toBe("group");
			// A switchable column is a member whose pair with the canonical one the
			// run kept: every member of the group except the canonical entity itself.
			expect(row.members).toBe(group.members.length - 1);
			expect(row.confidence).toBe(Math.min(...canonicalConfidences(fixture.run.catalog, canonical)).toFixed(2));
		}
	});

	it("puts the canonical entity on the left and counts the pairs on the right", async () => {
			const group = groupsOfCatalog(fixture.run.catalog, ["groupsOfDuplicates"])[0];
		expect(group).toBeDefined();
		if (group === undefined) return;
		await fixture.page.openTab("findings");
		const row = (await findings.rowsOfKind("group"))[0];
		expect(row).toBeDefined();
		if (row === undefined) return;
		// The catalog may name no canonical entity; the page then takes the first
		// member the CLI listed — the same fallback the group record uses.
		const expectedCanonical = group.canonical ?? group.members[0];

		expect(await groupView.canonicalOf(row)).toBe(expectedCanonical);
		expect(row.a).toBe(expectedCanonical);
		expect(row.members).toBe(group.members.length - 1);
		expect(await groupView.pairsOf(row)).toBe(group.pairs);
	});

	it("switches the right column through every member of the group", async () => {
		const group = groupsOfCatalog(fixture.run.catalog, ["groupsOfDuplicates"])[0];
		expect(group).toBeDefined();
		if (group === undefined) return;
		await fixture.page.openTab("findings");
		await findings.openKind("group");
		const row = (await findings.rowsOfKind("group"))[0];
		expect(row).toBeDefined();
		if (row === undefined) return;
		await findings.clickRow(row.a, row.b);

		const members = await groupView.members();
		expect(await groupView.canonical()).toBe(group.canonical ?? group.members[0]);
		expect(members.length).toBe(group.members.length - 1);
		expect(group.confidence.length).toBe(group.pairs);
		for (const member of members) {
			expect(member.name, "a member tab names an entity").not.toBe("");
			expect(member.path).not.toBe("");
			expect(group.confidence.map((value) => value.toFixed(2))).toContain(member.confidence);
		}

		// The canonical stays on the left when a member is switched.
		const before = await groupView.leftLocation();
		await groupView.selectMember(0);
		expect(await groupView.leftStaysCanonical(before)).toBe(true);
		await fixture.page.screenshot("eu-findings-group");
	});
});
