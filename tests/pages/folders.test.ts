"use strict";

// By folder: a folder node states how many findings its folder holds, per kind
// and per tier, and opening a folder lists exactly those rows. The page holds one
// row per pair (the CLI prints one message per entity side), so the tree is
// compared with the table — and with the CLI's folder names, never with its
// message count.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { byFolder } from "@md-code/utils/tests";
import { createFindings } from "@md-code/entities-uniqueness/tests/Model/findings";
import { createFolders } from "@md-code/entities-uniqueness/tests/Model/folders";
import { openReport, type ReportFixture } from "./fixture";

// Two real folders: the pair below lives in one folder on each side.
const SHEET = "Duplicates/partials/routes";

describe("by folder", () => {
	let fixture: ReportFixture;
	let folders: ReturnType<typeof createFolders>;

	beforeAll(async () => {
		fixture = await openReport(SHEET);
		folders = createFolders(fixture.page);
	}, 240_000);

	afterAll(async () => {
		await fixture?.close();
	});

	it("states one node per folder that holds a finding, with its counts", async () => {
		await fixture.page.openTab("findings");
		// A group spans folders, so it belongs to none: the tree counts pair rows only.
		const rows = (await createFindings(fixture.page).rows()).filter((row) => row.kind !== "group");
		const expected = new Map<string, { count: number; duplicate: number; group: number; partial: number; error: number; warning: number }>();
		for (const row of rows) {
			const path = folders.folderOf(row.a);
			const counts = expected.get(path) ?? { count: 0, duplicate: 0, group: 0, partial: 0, error: 0, warning: 0 };
			counts.count += 1;
			counts[row.kind] += 1;
			counts[row.tier] += 1;
			expected.set(path, counts);
		}

		await fixture.page.openTab("folders");
		const leaves = (await folders.nodes()).filter((node) => node.path !== "." && node.path !== "");
		expect(leaves.length).toBe(expected.size);
		for (const node of leaves) {
			const counts = expected.get(node.path);
			expect(counts, `folder ${node.path} is on the page but holds no row`).toBeDefined();
			if (counts === undefined) continue;
			expect(node.count).toBe(counts.count);
			expect(node.duplicate).toBe(counts.duplicate);
			expect(node.group).toBe(counts.group);
			expect(node.partial).toBe(counts.partial);
			expect(node.error).toBe(counts.error);
			expect(node.warning).toBe(counts.warning);
		}

		// Every folder the page names is a folder the report printed a finding for. Both
		// spell their paths relative to the sheet, so no translation is needed.
		const printed = byFolder(fixture.report.findings);
		for (const node of leaves) {
			expect(printed.has(node.path), `folder ${node.path} is not in the CLI report`).toBe(true);
		}
		await fixture.page.screenshot("eu-folders-partial");
	});

	it("lists the findings of the folder a reader opens", async () => {
		await fixture.page.openTab("findings");
		const rows = await createFindings(fixture.page).rows();
		const folder = folders.folderOf(rows[0]?.a ?? "");
		const expected = rows.filter((row) => row.kind !== "group" && folders.folderOf(row.a) === folder);
		await fixture.page.openTab("folders");
		await folders.open(folder);
		const listed = await folders.listed();

		expect(listed.length).toBe(expected.length);
		for (const row of listed) {
			const source = expected.find((entry) => entry.a === row.a && entry.b === row.b);
			expect(source, `folder row ${row.a} / ${row.b} is not in the findings table`).toBeDefined();
			if (source === undefined) continue;
			expect(row.kind).toBe(source.kind);
			expect(row.tier).toBe(source.tier);
			expect(row.confidence).toBe(source.confidence);
			expect(row.findingId).toBeTruthy();
		}
	});
});
