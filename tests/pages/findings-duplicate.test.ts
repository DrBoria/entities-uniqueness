"use strict";

// Findings, kind duplicate: the one pair the CLI printed, with the confidence and
// the top signal of the run, and a board that joins the two copies line by line.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFindingsDuplicate } from "@md-code/entities-uniqueness/tests/Model/findings-duplicate";
import { createFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { createPairPanel } from "@md-code/entities-uniqueness/tests/Model/pair-panel";
import { openReport, type ReportFixture } from "./fixture";

const SHEET = "Duplicates/duplicates/methods";
const A = "RequestyHandler.ts#RequestyHandler";
const B = "UnboundHandler.ts#UnboundHandler";

// A catalog side and link, as the run wrote them — the test reads the catalog's
// own spelling, never a page attribute.
type CatalogSide = { name?: string; sourceFile?: string };
type CatalogLink = { signal?: string; name?: string; aLine?: number | null; bLine?: number | null };
type CatalogMatch = { a?: CatalogSide; b?: CatalogSide; links?: CatalogLink[] };

const sideId = (side: CatalogSide | undefined): string => `${side?.sourceFile ?? ""}#${side?.name ?? ""}`;

const catalogLinksOf = (catalog: unknown, a: string, b: string): string[] => {
	const matches = (catalog as { matches?: CatalogMatch[] } | null)?.matches ?? [];
	const match = matches.find((entry) => sideId(entry.a) === a && sideId(entry.b) === b);

	return (match?.links ?? []).map((link) => `${link.signal}:${link.name}:${link.aLine}:${link.bLine}`);
};

const linkKey = (link: { signal: string; name: string; aLine: number | null; bLine: number | null }): string =>
	`${link.signal}:${link.name}:${link.aLine}:${link.bLine}`;

describe("findings, duplicate", () => {
	let fixture: ReportFixture;
	let findings: ReturnType<typeof createFindings>;
	let pair: ReturnType<typeof createPairPanel>;
	let duplicate: ReturnType<typeof createFindingsDuplicate>;

	beforeAll(async () => {
		fixture = await openReport(SHEET);
		findings = createFindings(fixture.page);
		pair = createPairPanel(fixture.page);
		duplicate = createFindingsDuplicate(fixture.page, findings, pair);
	}, 240_000);

	afterAll(async () => {
		await fixture?.close();
	});

	it("shows one row per pair, with both sides named", async () => {
		await fixture.page.openTab("findings");
		await findings.openKind("duplicate");
		const rows = await findings.rowsOfKind("duplicate");

		// The table is keyed by the pair: one row per pair the report printed, not
		// one per entity side.
		expect(rows.length).toBe(fixture.report.findings.filter((finding) => finding.kind === "duplicate").length);
		expect(rows.map((row) => [row.a, row.b])).toEqual([[A, B]]);
	});

	it("states the confidence, the tier and the top signal of the CLI pair", async () => {
		const cli = fixture.report.pairs[0];
		expect(cli).toBeDefined();
		if (cli === undefined) return;
		const row = await findings.row(A, B);

		expect(row).not.toBeNull();
		if (row === null) return;
		expect(row.kind).toBe("duplicate");
		expect(row.tier).toBe("error");
		expect(row.confidence).toBe(cli.confidence);
		expect(row.topSignal).toBe(cli.topSignal?.toLowerCase());
		expect(row.topSignal).toBe("methods");
		expect(await duplicate.confidenceOf(row)).toContain(cli.confidence);
	});

	it("opens the pair: same message as the CLI, every shared method as a ribbon", async () => {
		await findings.clickRow(A, B);
		const printed = fixture.report.findings.find((finding) => finding.a === A && finding.b === B);
		expect(printed).toBeDefined();

		const message = await pair.message();
		// The verdict sentence carries the run's own numbers: the confidence the CLI
		// printed for this very pair, on both entity names.
		expect(message).toContain("RequestyHandler");
		expect(message).toContain(fixture.report.pairs[0]?.confidence ?? "n/a");

		// The block is the CLI's own markdown, verbatim: id line, confidence line
		// and the shared method list the terminal prints.
		const cli = await pair.cliText();
		expect(cli).toContain("duplicate:RequestyHandler.ts#RequestyHandler");
		expect(cli).toContain("UnboundHandler.ts#UnboundHandler");
		expect(cli).toContain("confidence 0.88 · top signal Methods");
		expect(cli).toContain("scores");
		expect(cli).toContain("**Fix**");
		expect(cli).toContain("5 shared method(s)");
		// The same verdict sentence the terminal prints under "Why each one matched".
		expect(fixture.run.stderr).toContain(message);

		// The panel opens on the signal that linked the pair best (signature has
		// the most semantic links here); the method ribbons are one mode away.
		expect(await pair.activeMode()).toBe("signature");
		await pair.openMode("methods");
		expect(await pair.activeMode()).toBe("methods");
		for (const name of ["fetchModel", "getModel", "processUsageMetrics", "createMessage", "completePrompt"]) {
			expect(await pair.namesOfTone("same")).toContain(name);
		}

		// Every drawn arc says which ribbon it belongs to (debugging handle on the path).
		const drawn = await pair.drawnArcs();
		expect(drawn).toBeGreaterThan(0);
		expect(drawn).toBe(await duplicate.ribbonCount());
		await fixture.page.screenshot("eu-findings-duplicate");
	});

	it("keeps the kind chips in step with the table", async () => {
		await fixture.page.openTab("findings");
		const rows = await findings.rows();
		const chips = await findings.kindChips();

		expect(chips.map((chip) => chip.kind)).toEqual(["all", "duplicate", "group", "partial"]);
		// One row per pair plus one per group: every chip counts the page's rows.
		expect(chips[0].count).toBe(rows.length);
		expect(chips[1].count).toBe(rows.filter((row) => row.kind === "duplicate").length);
		expect(chips[2].count).toBe(rows.filter((row) => row.kind === "group").length);
		expect(chips[3].count).toBe(rows.filter((row) => row.kind === "partial").length);
		// The report counts the PAIR once; so does the page.
		expect(fixture.report.counters.duplicates).toBe(fixture.report.findings.filter((finding) => finding.kind === "duplicate").length);
		expect(chips[1].count).toBe(1);
	});

	// The sheet is about METHODS, and only that signal is compared line for line:
	// the pair's other signals also name lines the board has no token span for,
	// and one property has no counterpart on the right. The report and the
	// catalog are still compared over every signal below.
	const SIGNAL = "methods";
	const printedLines = (): Array<[number, number]> => {
		const pairs: Array<[number, number]> = [];
		for (const link of fixture.report.links(A, B)) {
			if (link.signal.toLowerCase() !== SIGNAL) continue;
			if (link.aLine === null || link.bLine === null) continue;
			pairs.push([link.aLine, link.bLine]);
		}

		return pairs;
	};

	it("every link the CLI report printed is drawn on the page", async () => {
		await fixture.page.openTab("findings");
		await findings.clickRow(A, B);
		const lines = printedLines();
		// The report printed something to draw in the first place.
		expect(lines.length).toBeGreaterThan(0);
		await pair.openMode(SIGNAL);
		const drawn = await duplicate.compareLabelStartAndEnd(lines);
		expect(drawn.map((link) => link.matched)).toEqual(lines.map(() => true));
	});

	it("the page draws no link the CLI report did not print", async () => {
		await fixture.page.openTab("findings");
		await findings.clickRow(A, B);
		const printed = new Set(printedLines().map(([aLine, bLine]) => `${aLine}:${bLine}`));
		await pair.openMode(SIGNAL);
		const drawn: Array<[number, number]> = [];
		for (const ribbon of await pair.ribbons()) {
			for (let at = 0; at < Math.min(ribbon.a.length, ribbon.b.length); at += 1) {
				const aLine = Number.parseInt(ribbon.a[at]?.line ?? "", 10);
				const bLine = Number.parseInt(ribbon.b[at]?.line ?? "", 10);
				if (Number.isFinite(aLine) && Number.isFinite(bLine)) drawn.push([aLine, bLine]);
			}
		}

		expect(drawn.filter(([aLine, bLine]) => !printed.has(`${aLine}:${bLine}`))).toEqual([]);
	});

	it("the catalog and the CLI report name the same links", async () => {
		const printed = fixture.report.links(A, B).map(linkKey).sort();
		const catalogued = catalogLinksOf(fixture.catalog, A, B).sort();

		expect(catalogued).toEqual(printed);
	});

	it("the page shows the same findings as the CLI report", async () => {
		await fixture.page.openTab("findings");
		await findings.openKind("all");
		const rows = (await findings.rows()).filter((row) => row.kind !== "group");
		const reported = fixture.report.findings.filter((finding) => finding.kind !== "group");

		expect(rows.length).toBe(reported.length);
		for (const row of rows) {
			const finding = reported.find((entry) => entry.a === row.a && entry.b === row.b);
			expect(finding, `${row.a} / ${row.b} has no report row`).toBeDefined();
			if (finding === undefined) continue;
			expect(row.kind).toBe(finding.kind);
			expect(row.confidence).toBe(finding.confidence.toFixed(2));
		}
		for (const finding of reported) {
			expect(rows.some((row) => row.a === finding.a && row.b === finding.b), `${finding.a} / ${finding.b} has no page row`).toBe(true);
		}
	});

	it("the ribbon goes from the method's line on the left to the same line on the right", async () => {
		await fixture.page.openTab("findings");
		await findings.clickRow(A, B);
		await pair.openMode("methods");
		// The two handlers declare the shared methods at the same offsets: 23/24
		// fetchModel, 28/29 getModel, 47/48 processUsageMetrics, 67/68 createMessage,
		// 148/148 completePrompt.
		const links = await duplicate.compareLabelStartAndEnd([
			[23, 24],
			[28, 29],
			[47, 48],
			[67, 68],
			[148, 148],
		]);

		expect(links.map((link) => link.matched)).toEqual([true, true, true, true, true]);
		expect(links[0].aNames).toContain("fetchModel");
		expect(links[0].bNames).toContain("fetchModel");
	});
});
