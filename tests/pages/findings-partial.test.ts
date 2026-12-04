"use strict";

// Findings, kind partial: a shape that cannot be extracted yet — the page names
// the shape on the left and the entity it is part of on the right, with the
// confidence the run measured for the very same pair.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { createFindingsPart } from "@md-code/entities-uniqueness/tests/Model/findings-part";
import { createPairPanel } from "@md-code/entities-uniqueness/tests/Model/pair-panel";
import { createSummary } from "@md-code/entities-uniqueness/tests/Model/summary";
import { openReport, type ReportFixture } from "./fixture";

const SHEET = "Duplicates/groupOfDuplicates/properties";

type Side = { path?: string; sourceFile?: string; name?: string };
type CatalogMatch = { kind?: string; confidence?: number; a?: Side; b?: Side };

const partialMatches = (catalog: unknown): CatalogMatch[] =>
	((catalog as { matches?: CatalogMatch[] } | null)?.matches ?? []).filter((match) => match.kind === "partial");

const idOf = (side: Side | undefined): string => `${side?.path ?? side?.sourceFile ?? ""}#${side?.name ?? ""}`;

const strongestPartial = (catalog: unknown): CatalogMatch | undefined =>
	[...partialMatches(catalog)].sort((left, right) => (right.confidence ?? 0) - (left.confidence ?? 0))[0];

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

	it("shows the partial the catalog states, at the printed confidence", async () => {
		const strongest = strongestPartial(fixture.run.catalog);
		expect(strongest).toBeDefined();
		if (strongest === undefined) return;
		const id = idOf(strongest.a);
		const against = idOf(strongest.b);
		const confidence = (strongest.confidence ?? 0).toFixed(2);

		await fixture.page.openTab("findings");
		await findings.openKind("partial");
		const rows = await findings.rowsOfKind("partial");
		expect(rows.length).toBeGreaterThan(0);
		const row = await findings.row(id, against);

		expect(row, `${id} → ${against} is not a row`).not.toBeNull();
		expect(row?.kind).toBe("partial");
		expect(row?.tier).toBe("warning");
		expect(row?.confidence).toBe(confidence);
	});

	it("repeats the CLI message and the CLI block for the partial", async () => {
		const strongest = strongestPartial(fixture.run.catalog);
		expect(strongest).toBeDefined();
		if (strongest === undefined) return;
		// The same pair in the report the terminal printed: it is filed as a PARTIAL.
		const printed = fixture.report.findings.find(
			(finding) => finding.a === idOf(strongest.a) && finding.b === idOf(strongest.b),
		);
		expect(printed).toBeDefined();

		await fixture.page.openTab("findings");
		const row = await findings.row(idOf(strongest.a), idOf(strongest.b));
		expect(row).not.toBeNull();
		if (row === null) return;
		await findings.clickRow(row.a, row.b);

		const message = await pair.message();
		// The panel states the verdict sentence the terminal prints for this pair.
		expect(message).toContain("share a large part");
		expect(fixture.run.stderr).toContain(message);
		expect(printed?.kind).toBe("partial");

		const cli = await pair.cliText();
		// The block is the pair's own CLI text: id, verdict line, scores and the fix.
		expect(cli).toContain("confidence 0.52 · top signal Properties");
		expect(cli).toContain("scores");
		expect(cli).toContain("**Fix**");
		await fixture.page.screenshot("eu-findings-partial");
	});

	it("says a partial is a PART of its target, not a weak duplicate", async () => {
		expect(fixture.run.stderr).toContain("share a large part");
		const strongest = strongestPartial(fixture.run.catalog);
		expect(strongest).toBeDefined();
		if (strongest === undefined) return;
		await fixture.page.openTab("findings");
		const row = await findings.row(idOf(strongest.a), idOf(strongest.b));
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
