"use strict";

// Findings, kind partial: a shape that cannot be extracted yet — the page names
// the shape on the left and the entity it is part of on the right, with the
// confidence the eslint message states for the very same pair.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { createFindingsPart } from "@md-code/entities-uniqueness/tests/Model/findings-part";
import { createPairPanel } from "@md-code/entities-uniqueness/tests/Model/pair-panel";
import { createSummary } from "@md-code/entities-uniqueness/tests/Model/summary";
import { openReport, type MessageFinding, type ReportFixture } from "./fixture";

const SHEET = "Duplicates/groupOfDuplicates/properties";

/** The name a side ends with: `path#line#Name` → `Name`. */
const nameOfSide = (side: string): string => side.slice(side.lastIndexOf("#") + 1);

/** The strongest partial the eslint messages state. */
const strongestPartial = (findings: readonly MessageFinding[]): MessageFinding | undefined =>
	[...findings].filter((finding) => finding.kind === "duplicatedPart").sort((a, b) => b.confidence - a.confidence)[0];

/** One row of the page whose two sides are the finding's two sides. */
const rowOf = async (
	findings: ReturnType<typeof createFindings>,
	finding: MessageFinding | undefined,
): Promise<Awaited<ReturnType<ReturnType<typeof createFindings>["row"]>> | null> => {
	if (finding === undefined) return null;
	const rows = await findings.rowsOfKind("partial");

	return rows.find((row) => row.a === finding.a && nameOfSide(row.b) === finding.b) ?? null;
};

describe("findings, partial", () => {
	let fixture: ReportFixture;
	let findings: ReturnType<typeof createFindings>;
	let pair: ReturnType<typeof createPairPanel>;
	let part: ReturnType<typeof createFindingsPart>;

	beforeAll(async () => {
		fixture = await openReport(SHEET);
		findings = createFindings(fixture.page);
		pair = createPairPanel(fixture.page);
		part = createFindingsPart(findings, pair);
	}, 240_000);

	afterAll(async () => {
		await fixture?.close();
	});

	it("shows the partial the eslint message states, at the printed confidence", async () => {
		const strongest = strongestPartial(fixture.findings);
		expect(strongest).toBeDefined();
		if (strongest === undefined) return;

		await fixture.page.openTab("findings");
		await findings.openKind("partial");
		const rows = await findings.rowsOfKind("partial");
		expect(rows.length).toBeGreaterThan(0);
		const row = await rowOf(findings, strongest);

		expect(row, `${strongest.a} → ${strongest.b} is not a row`).not.toBeNull();
		expect(row?.kind).toBe("partial");
		expect(row?.tier).toBe("warning");
		expect(row?.confidence).toBe(strongest.confidence.toFixed(2));
	});

	it("repeats the CLI message and the CLI block for the partial", async () => {
		const strongest = strongestPartial(fixture.findings);
		expect(strongest).toBeDefined();
		if (strongest === undefined) return;

		await fixture.page.openTab("findings");
		const row = await rowOf(findings, strongest);
		expect(row).not.toBeNull();
		if (row === null) return;
		await findings.clickRow(row.a, row.b);

		const message = await pair.message();
		// The panel states the verdict sentence the terminal prints for this pair.
		expect(message).toContain("share a large part");
		expect(fixture.run.stderr).toContain(message);
		expect(strongest.kind).toBe("duplicatedPart");

		const cli = await pair.cliText();
		// The block is the pair's own CLI text: id, verdict line, scores and the fix.
		expect(cli).toContain("confidence 0.52 · top signal Properties");
		expect(cli).toContain("scores");
		expect(cli).toContain("**Fix**");
		await fixture.page.screenshot("eu-findings-partial");
	});

	it("says a partial is a PART of its target, not a weak duplicate", async () => {
		expect(fixture.run.stderr).toContain("share a large part");
		const strongest = strongestPartial(fixture.findings);
		expect(strongest).toBeDefined();
		if (strongest === undefined) return;
		await fixture.page.openTab("findings");
		const row = await rowOf(findings, strongest);
		expect(row).not.toBeNull();
		if (row === null) return;
		const rowCount = await findings.rowCount();

		const shared = await part.sharedPartOf(row);
		expect(shared.message).toContain("share a large part");
		expect(shared.names.length).toBeGreaterThan(0);
		expect(await part.ribbonTones()).toContain("same");

		// The tiles live on the summary ribbon; the rows were read on the findings one.
		await fixture.page.openTab("summary");
		const summary = createSummary(fixture.page);
		expect(await summary.tileCount("duplicate")).toBe(0);
		expect(await summary.tileCount("partial")).toBe(rowCount);
		const counters = await fixture.page.counters();
		// The page files these shares under "partial" and never under "duplicate".
		expect(counters.partials).toBeGreaterThan(0);
		expect(counters.duplicates).toBe(0);
	});
});
