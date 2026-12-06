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

/** The name a side ends with: `path#line#Name` → `Name`. */
const nameOfSide = (side: string): string => side.slice(side.lastIndexOf("#") + 1);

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
		expect(rows.length).toBe(fixture.findings.filter((finding) => finding.kind === "duplicate").length);
		expect(rows.map((row) => [row.a, row.b])).toEqual([[A, B]]);
	});

	it("states the confidence and the top signal of the CLI pair", async () => {
		const cli = fixture.findings[0];
		expect(cli).toBeDefined();
		if (cli === undefined) return;
		const row = await findings.row(A, B);

		expect(row).not.toBeNull();
		if (row === null) return;
		expect(row.kind).toBe("duplicate");
		expect(row.tier).toBe("error");
		expect(row.confidence).toBe(cli.confidence.toFixed(2));
		expect(row.topSignal).toBe("methods");
		expect(await duplicate.confidenceOf(row)).toContain(row.confidence);
	});

	it("opens the pair: same message as the CLI, every shared method as a ribbon", async () => {
		await findings.clickRow(A, B);
		const printed = fixture.findings.find((finding) => finding.a === A && finding.b === "UnboundHandler");
		expect(printed).toBeDefined();

		const message = await pair.message();
		// The verdict sentence carries the run's own numbers: the confidence the CLI
		// printed for this very pair, on both entity names.
		expect(message).toContain("RequestyHandler");
		expect(message).toContain(printed?.confidence.toFixed(2) ?? "n/a");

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
		expect(fixture.findings.filter((finding) => finding.kind === "duplicate")).toHaveLength(1);
		expect(chips[1].count).toBe(1);
	});

	it("the page shows the same findings as the eslint messages", async () => {
		await fixture.page.openTab("findings");
		await findings.openKind("all");
		const rows = (await findings.rows()).filter((row) => row.kind !== "group");
		const reported = fixture.findings.filter((finding) => finding.kind !== "group");

		expect(rows.length).toBe(reported.length);
		for (const row of rows) {
			const finding = reported.find((entry) => entry.a === row.a && entry.b === nameOfSide(row.b));
			expect(finding, `${row.a} / ${row.b} has no eslint message`).toBeDefined();
			if (finding === undefined) continue;
			expect(row.kind).toBe(finding.kind);
			expect(row.confidence).toBe(finding.confidence.toFixed(2));
		}
		for (const finding of reported) {
			expect(
				rows.some((row) => row.a === finding.a && nameOfSide(row.b) === finding.b),
				`${finding.a} / ${finding.b} has no page row`,
			).toBe(true);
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
