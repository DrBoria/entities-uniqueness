// The CU report page as a black box: a reference sheet of every finding kind is
// run through the real ESLint CLI, the HTML the run wrote is opened in Chromium
// and every row, counter, member switch and pair panel is held against the CLI
// messages and the sheet's expectation.

import { rmSync } from "node:fs";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { readSource } from "@md-code/utils/fs";
import type { PageModel, RobotFindingRow } from "@md-code/utils/testing";

import {
	cleanupPageRuns,
	readExpected,
	runPageSheet,
	sentenceOf,
} from "@md-code/entities-uniqueness/tests/Model/cli";
import type { CliFinding } from "@md-code/entities-uniqueness/tests/Model/cli";
import { readFindings, readPlace } from "@md-code/entities-uniqueness/tests/Model/findings";
import type { FindingPlace } from "@md-code/entities-uniqueness/tests/Model/findings";
import { duplicateRows } from "@md-code/entities-uniqueness/tests/Model/findings-duplicate";
import { readGroupMembers, groupRows } from "@md-code/entities-uniqueness/tests/Model/findings-group";
import { partRows } from "@md-code/entities-uniqueness/tests/Model/findings-part";
import { readFolders } from "@md-code/entities-uniqueness/tests/Model/folders";
import { openReportPage } from "@md-code/entities-uniqueness/tests/Model/page";
import {
	lineOfLocation,
	readHighlights,
	readPairPanel,
	selectGroupMember,
} from "@md-code/entities-uniqueness/tests/Model/pair-panel";
import { readSummary } from "@md-code/entities-uniqueness/tests/Model/summary";

afterAll(cleanupPageRuns);

const SHEETS = [
	{
		id: "Duplicates/duplicates/methods/requesty-vs-unbound",
		htmlName: "eu-duplicate-requesty-vs-unbound.html",
		screenshots: true,
	},
	{ id: "Duplicates/groupOfDuplicates/signature/properties", htmlName: "eu-group-properties.html", screenshots: false },
	{ id: "Duplicates/partials/signature/properties", htmlName: "eu-partial-properties.html", screenshots: false },
] as const;

const CLI_KIND_TO_CANONICAL: Readonly<Record<string, string>> = {
	duplicate: "duplicate",
	group: "groupOfDuplicates",
	partial: "duplicatedPart",
};

const KIND_LABEL: Readonly<Record<string, string>> = {
	duplicate: "Duplicates",
	groupOfDuplicates: "Group of duplicates",
	duplicatedPart: "Partials",
};

const canonicalOfCli = (kind: string): string => CLI_KIND_TO_CANONICAL[kind] ?? kind;

const expectedSeverityOf = (severity: unknown): "error" | "warning" => {
	const text = String(severity);
	return text === "warning" || text === "warn" || text === "1" ? "warning" : "error";
};

const pairKey = (left: FindingPlace, right: FindingPlace): string =>
	[`${left.path}#${left.name}:${String(left.line)}`, `${right.path}#${right.name}:${String(right.line)}`].sort().join(" ↔ ");

const folded = (row: RobotFindingRow): boolean => row.kind === "groupOfDuplicates" && row.id.startsWith("duplicate:");

const placeOfRow = (row: RobotFindingRow, cli: CliFinding): FindingPlace | null => {
	const left = readPlace(row.cellA);
	if (left !== null && left.path === cli.path && left.line === cli.line) return left;
	if (row.kind !== "duplicatedPart") return null;
	const right = readPlace(row.cellB);
	return right !== null && right.path === cli.path && right.line === cli.line ? right : null;
};

const rowOfCli = (rows: readonly RobotFindingRow[], cli: CliFinding): RobotFindingRow | undefined =>
	rows.find(
		(row) => row.kind === canonicalOfCli(cli.kind) && placeOfRow(row, cli) !== null,
	);

const rowOfExpected = (
	rows: readonly RobotFindingRow[],
	code: string,
	path: string,
	line: number,
): RobotFindingRow | undefined => {
	const kind = CLI_KIND_TO_CANONICAL[code] ?? code;
	return rows.find((row) => {
		const left = readPlace(row.cellA);
		if (row.kind === kind && left !== null && left.path === path && left.line === line) {
			return true;
		}
		if (row.kind !== kind || row.kind !== "duplicatedPart") return false;
		const right = readPlace(row.cellB);
		return right !== null && right.path === path && right.line === line;
	});
};

interface BoardReading {
	readonly columns: readonly string[];
	readonly ribbons: number;
	readonly captions: readonly string[];
	readonly tones: readonly string[];
	readonly text: string;
}

/**
 * A ribbon caption is ONE WORD or TWO: what was compared, nothing more
 * (`property`, `property type`, `method type`). A piece that is not fully
 * identical keeps its share at the END (`property type · 47%`); an identical
 * piece carries its word alone. This holds that one caption: it is exactly the
 * word, or the word with its share — no arrow, no side values, no state word.
 */
const captionIsWord = (captions: readonly string[], what: string): boolean =>
	captions.some((caption) => caption === what || caption.startsWith(`${what} · `));

const readBoard = async (model: PageModel): Promise<BoardReading> => {
	const panel = model.find("pair-panel");
	const columns = await panel
		.locator("[data-column]")
		.evaluateAll((nodes) => nodes.map((node) => String(node.getAttribute("data-column") ?? "")));
	const ribbons = await panel.locator("[data-ribbon]").count();
	const captions = await panel
		.locator("[data-caption]")
		.evaluateAll((nodes) => nodes.map((node) => String(node.textContent ?? "").trim()));
	const tones = await panel
		.locator('[data-testid="pair-connections"] li')
		.evaluateAll((nodes) => nodes.map((node) => String(node.getAttribute("data-tone") ?? "")));
	const text = await panel.innerText();

	return { columns, ribbons, captions, tones, text };
};

const selectMode = async (model: PageModel, key: string): Promise<void> => {
	const button = model.find("pair-panel").locator(`[data-testid="mode-${key}"]`);
	await button.click();
	await button.and(model.find("pair-panel").locator('[aria-pressed="true"]')).waitFor({ state: "visible" });
};

describe("entities-uniqueness report page", () => {
	for (const sheet of SHEETS) {
		it(`shows the findings of ${sheet.id} the CLI printed`, async () => {
			const run = await runPageSheet(sheet.id, { htmlName: sheet.htmlName });
			const expected = readExpected(sheet.id);
			const page = await openReportPage(run.htmlPath, run.workDir);
			try {
				expect(await page.robot.tabs()).toEqual(["summary", "folders", "findings"]);
				expect(await page.robot.activeTab()).toBe("summary");

				const summary = await readSummary(page.model);
				expect(summary.counters["findings"]).toBe(run.findings.length);
				expect(summary.counters["duplicate"]).toBe(run.findings.filter((item) => item.kind === "duplicate").length);
				expect(summary.counters["group"]).toBe(run.findings.filter((item) => item.kind === "group").length);
				expect(summary.counters["partial"]).toBe(run.findings.filter((item) => item.kind === "partial").length);

				const folders = await readFolders(page.robot);
				expect(folders.length).toBeGreaterThan(0);
				expect(folders.some((folder) => folder.count > 0)).toBe(true);

				const rows = await readFindings(page.robot);
				const listedRows = rows.filter((row) => !folded(row));
				expect(listedRows.length).toBe(run.findings.length);
				expect(listedRows.length).toBe(expected.length);
				expect(listedRows.filter((row) => row.severity === "error").length).toBe(
					run.findings.filter((item) => item.severity === "error").length,
				);
				expect(listedRows.filter((row) => row.severity === "warning").length).toBe(
					run.findings.filter((item) => item.severity === "warning").length,
				);

				for (const cli of run.findings) {
					const row = rowOfCli(rows, cli);
					expect(row, `row for ${cli.kind} at ${cli.path}:${String(cli.line)}`).toBeDefined();
					if (row === undefined) continue;
					const kind = canonicalOfCli(cli.kind);
					expect(row.kind).toBe(kind);
					expect(row.cellKind).toContain(KIND_LABEL[kind] ?? "");
					expect(row.category, "the row states the top category").not.toBe("");
					expect(row.severity).toBe(cli.severity);
					expect(row.cellConfidence).not.toMatch(/undefined|NaN/);
					expect(Number(row.cellConfidence)).toBeGreaterThan(0);
					if (cli.confidence !== null) expect(row.cellConfidence).toBe(cli.confidence.toFixed(2));
				}

				for (const entry of expected) {
					const row = rowOfExpected(rows, entry.code, entry.path, entry.line ?? 0);
					expect(row, `expected ${entry.code} at ${entry.path}:${String(entry.line ?? 0)}`).toBeDefined();
					if (row === undefined) continue;
					if (entry.severity !== undefined) expect(row.severity).toBe(expectedSeverityOf(entry.severity));
				}

				const groupPairKeys: string[] = [];
				for (const groupRow of groupRows(rows)) {
					const panel = await readPairPanel(page.robot, page.model, groupRow);
					const members = await readGroupMembers(page.robot);
					expect(panel.highlighted).toBeGreaterThan(0);
					expect(await readHighlights(page.robot)).toBeGreaterThan(0);
					const cli = run.findings.find((item) => item.kind === "group");
					expect(cli, "the CLI printed a group message").toBeDefined();
					if (cli !== undefined) expect(panel.cli).toBe(cli.text);
					const expectedGroup = expected.find((entry) => entry.code === "groupOfDuplicates");
					if (expectedGroup?.members !== undefined) {
						for (const member of expectedGroup.members) {
							expect(members.map((option) => option.id)).toContain(`${member.path}#${member.name}`);
						}
					}
					if (cli !== undefined) {
						expect(members.map((member) => member.id).sort()).toEqual(
							cli.connections.map((connection) => `${connection.memberPath}#${connection.memberName}`).sort(),
						);
					}
					const leftPlace = panel.placeA;
					const collected: { anchor: string; member: string; label: string }[] = [];
					let current = panel;
					for (let index = 0; index < members.length; index += 1) {
						const memberId = members[index]?.id ?? "";
						const path = memberId.split("#")[0] ?? "";
						const label = memberId.split("#")[1] ?? "";
						expect(current.placeA).toBe(leftPlace);
						expect(current.placeB).toBe(path);
						expect(lineOfLocation(current.locA)).toBeGreaterThan(0);
						expect(lineOfLocation(current.locB)).toBeGreaterThan(0);
						collected.push({
							anchor: `${current.placeA}:${String(lineOfLocation(current.locA))}`,
							member: `${current.placeB}:${String(lineOfLocation(current.locB))}`,
							label,
						});
						groupPairKeys.push(
							pairKey(
								{ name: label, path: current.placeA, line: lineOfLocation(current.locA) },
								{ name: label, path: current.placeB, line: lineOfLocation(current.locB) },
							),
						);
						if (index < members.length - 1) {
							current = await selectGroupMember({
													robot: page.robot,
													model: page.model,
													memberId: members[index + 1]?.id ?? "",
												});
						}
					}
					if (members.length > 1) {
						const previous = await selectGroupMember({
							robot: page.robot,
							model: page.model,
							memberId: members[members.length - 2]?.id ?? "",
						});
						expect(previous.placeA).toBe(leftPlace);
						expect(previous.placeB).toBe((members[members.length - 2]?.id ?? "").split("#")[0] ?? "");
					}
					if (cli !== undefined) {
						const order = (item: { anchor: string; member: string; label: string }): string =>
							`${item.anchor}|${item.member}|${item.label}`;
						const printed = cli.connections
							.map((connection) => ({
								anchor: `${connection.anchorPath}:${String(connection.anchorLine)}`,
								member: `${connection.memberPath}:${String(connection.memberLine)}`,
								label: connection.memberName,
							}))
							.sort((left, right) => order(left).localeCompare(order(right)));
						const shown = collected.sort((left, right) => order(left).localeCompare(order(right)));
						expect(shown).toEqual(printed);
					}
				}

				const duplicatePairs: string[] = [];
				const partPairs: string[] = [];
				for (const row of [...duplicateRows(rows), ...partRows(rows)]) {
					const place = readPlace(row.cellA);
					const inner = readPlace(row.cellB);
					const cli = run.findings.find(
						(item) =>
							canonicalOfCli(item.kind) === row.kind &&
							((place !== null && item.path === place.path && item.line === place.line) ||
								(row.kind === "duplicatedPart" &&
									inner !== null &&
									item.path === inner.path &&
									item.line === inner.line)),
					);
					expect(cli, `the CLI printed ${row.kind} at ${row.cellA}`).toBeDefined();
					const panel = await readPairPanel(page.robot, page.model, row);
					expect(panel.highlighted).toBeGreaterThan(0);
					const board = await readBoard(page.model);
					expect(board.ribbons, `ribbons in the default mode of ${row.kind} at ${row.cellA}`).toBeGreaterThan(0);
					expect(board.tones.every((tone) => tone === "same" || tone === "differs")).toBe(true);
					if (cli === undefined || place === null) continue;
					// The page console block holds the finding's sentence; the terminal
					// prints the sentence plus its detail tail, so the page is held against
					// the sentence alone.
					expect(panel.cli).toBe(sentenceOf(cli.text));
					const isPart = row.kind === "duplicatedPart";
					if (isPart) {
						expect(inner, `partial row ${row.id} names its inner block`).not.toBeNull();
						if (inner === null) continue;
						expect(panel.placeA).toBe(place.path);
						expect(lineOfLocation(panel.locA)).toBe(place.line);
						expect(panel.placeB).toBe(inner.path);
						expect(lineOfLocation(panel.locB)).toBe(inner.line);
						const panelText = await page.model.find("pair-panel").innerText();
						expect(panelText).toContain(`\`${inner.name}\` is a block of \`${place.name}\``);
						// The outer/inner place markers are the terminal's detail tail, not the
						// page's sentence, so they are held against the whole CLI text.
						expect(cli.text).toContain(`outer ${place.path}:${String(place.line)}–`);
						expect(cli.text).toContain(`inner ${inner.path}:${String(inner.line)}–`);
					} else {
						expect(panel.placeA).toBe(cli.path);
						expect(place.line).toBe(cli.line);
						const rightPath = row.b.split("#")[0] ?? "";
						expect(panel.placeB).toBe(rightPath);
					}
					const rightName = row.b.split("#")[1] ?? "";
					const leftLine = lineOfLocation(panel.locA);
					const rightLine = lineOfLocation(panel.locB);
					expect(leftLine).toBeGreaterThan(0);
					expect(rightLine).toBeGreaterThan(0);
					const key = pairKey(
						{ name: row.a.split("#")[1] ?? "", path: panel.placeA, line: leftLine },
						{ name: rightName, path: panel.placeB, line: rightLine },
					);
					if (row.kind === "duplicate") duplicatePairs.push(key);
					else partPairs.push(key);
				}

				expect(new Set(duplicatePairs).size).toBe(duplicatePairs.length);
				expect(new Set(partPairs).size).toBe(partPairs.length);
				expect(duplicatePairs.filter((key) => partPairs.includes(key))).toEqual([]);
				const individual = [...duplicatePairs, ...partPairs];
				expect(new Set(individual).size).toBe(individual.length);
				expect(individual.filter((key) => groupPairKeys.includes(key))).toEqual([]);

				if (sheet.htmlName === "eu-duplicate-requesty-vs-unbound.html") {
					const anchor = listedRows[0];
					if (anchor !== undefined) {
						await readPairPanel(page.robot, page.model, anchor);
						for (const mode of ["methods", "signature", "inheritance"] as const) {
							await selectMode(page.model, mode);
							const board = await readBoard(page.model);
							expect(board.columns, `two source columns in ${mode}`).toEqual(["0", "1"]);
							expect(board.ribbons, `ribbons in ${mode}`).toBeGreaterThan(0);
							expect(board.tones.every((tone) => tone === "same" || tone === "differs")).toBe(true);
							expect(board.captions.length, `captions in ${mode}`).toBeGreaterThan(0);
						}
						await selectMode(page.model, "methods");
						const methods = await readBoard(page.model);
						expect(captionIsWord(methods.captions, "property")).toBe(true);
						expect(captionIsWord(methods.captions, "method")).toBe(true);
						expect(captionIsWord(methods.captions, "property type")).toBe(false);
						expect(captionIsWord(methods.captions, "method type")).toBe(false);
						expect(
							methods.captions.every((caption) => !caption.includes("↔")),
							"no method caption carries an arrow",
						).toBe(true);
						await selectMode(page.model, "signature");
						const signature = await readBoard(page.model);
						expect(captionIsWord(signature.captions, "name")).toBe(true);
						expect(captionIsWord(signature.captions, "member type")).toBe(true);
						expect(captionIsWord(signature.captions, "return type")).toBe(true);
						expect(
							signature.captions.every((caption) => !caption.includes("↔")),
							"no signature caption carries an arrow",
						).toBe(true);
						// The link fragment is the terminal's detail tail, not the page's
						// sentence, so it is held against the whole CLI text of the anchor.
						const anchorCli = run.findings.find((item) => placeOfRow(anchor, item) !== null);
						expect(anchorCli, "the anchor has a CLI finding").toBeDefined();
						if (anchorCli !== undefined) {
							expect(anchorCli.text).toContain("member  0  a:5:1 ↔ —");
						}
					}
				}

				if (sheet.screenshots) {
					await page.robot.openTab("summary");
					await page.robot.screenshot("eu-$1");
					await page.robot.openTab("folders");
					await page.robot.screenshot("eu-$1");
					await page.robot.openTab("findings");
					const firstRow = listedRows[0];
					if (firstRow !== undefined) await readPairPanel(page.robot, page.model, firstRow);
					await page.robot.screenshot("eu-$1");
					for (const name of ["eu-$1", "eu-$1", "eu-$1"]) {
						const file = path.join(run.workDir, `${name}.png`);
						const shot = readSource(file);
						expect(shot, `${name}.png exists`).not.toBeNull();
						expect(shot?.size ?? 0, `${name}.png has bytes`).toBeGreaterThan(0);
					}
					expect(readSource(run.htmlPath)?.text ?? "").toContain('id="utils-data"');
				}
			} finally {
				await page.close();
				rmSync(run.workDir, { recursive: true, force: true });
			}
		});
	}
});
