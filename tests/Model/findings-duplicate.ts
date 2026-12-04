// THE DUPLICATE VIEW: how two copies of one shape are drawn side by side — the
// line every ribbon leaves, the line it lands on, and the code rows of the two
// panels. A caller states lines; the model answers whether the page joins them.

import { testIdSelector } from "@md-code/utils/tests";

import type { FindingRow, FindingsModel } from "@md-code/entities-uniqueness/tests/Model/findings";
import type { PairPanelModel, Ribbon } from "@md-code/entities-uniqueness/tests/Model/pair-panel";
import type { ReportPage } from "@md-code/entities-uniqueness/tests/Model/page";

/** One expected ribbon, held against the page. */
export interface LabelLink {
	/** The left line the caller expected. */
	aLine: number;
	/** The right line the caller expected. */
	bLine: number;
	/** The names the ribbon joins, left then right. */
	aNames: string[];
	bNames: string[];
	/** Whether a drawn ribbon starts and ends on those lines. */
	matched: boolean;
}

/** One code row of one panel of the board. */
export interface CodeRow {
	line: number;
	tone: string;
	text: string;
}

/** One column of the diff board. */
export interface CodePanel {
	/** The row at a line, or `null` when the panel does not show it. */
	row(line: number): Promise<CodeRow | null>;
	/** Every row the panel shows. */
	rows(): Promise<CodeRow[]>;
}

/** The duplicate view, as a test drives it. */
export interface FindingsDuplicateModel {
	/**
	 * For every `[left, right]` line pair, find the ribbon that runs from the
	 * left line to the right line and report whether it was drawn.
	 */
	compareLabelStartAndEnd(pairs: ReadonlyArray<readonly [number, number]>): Promise<LabelLink[]>;
	/** Every `[left, right]` line pair the board paints, across every signal mode. */
	drawnLinks(): Promise<Array<[number, number]>>;
	/** How many ribbons the board drew. */
	ribbonCount(): Promise<number>;
	/** The confidence cell of the row, as the table prints it. */
	confidenceOf(row: FindingRow): Promise<string>;
	/** The top signal the row names. */
	topSignalOf(row: FindingRow): Promise<string | undefined>;
	/** The left code column of the board. */
	leftPanel(): CodePanel;
	/** The right code column of the board. */
	rightPanel(): CodePanel;
}

const lineIn = (ends: readonly { line: string }[], line: number): boolean =>
	ends.some((end) => end.line === String(line));

const namesAt = (ends: readonly { name: string; line: string }[], line: number): string[] =>
	ends.filter((end) => end.line === String(line)).map((end) => end.name);

const panelOf = (report: ReportPage, testId: "diff-column-a" | "diff-column-b"): CodePanel => {
	const rowsOf = async (): Promise<CodeRow[]> => {
		const rows: CodeRow[] = [];
		for (const node of await report.find(testId).locator(testIdSelector("diff-row")).all()) {
			const line = Number.parseInt((await node.getAttribute("data-anchor")) ?? "", 10);
			if (!Number.isFinite(line)) continue;
			rows.push({
				line,
				tone: (await node.getAttribute("data-tone")) ?? "",
				text: (await node.innerText()).trim(),
			});
		}

		return rows;
	};

	return {
		row: async (line) => (await rowsOf()).find((row) => row.line === line) ?? null,
		rows: rowsOf,
	};
};

/** A model over the duplicate view of one report page. */
export const createFindingsDuplicate = (
	report: ReportPage,
	findings: FindingsModel,
	pair: PairPanelModel,
): FindingsDuplicateModel => ({
	compareLabelStartAndEnd: async (pairs) => {
		const ribbons: Ribbon[] = await pair.ribbons();

		return pairs.map(([aLine, bLine]) => {
			const ribbon = ribbons.find((entry) => lineIn(entry.a, aLine) && lineIn(entry.b, bLine));

			return {
				aLine,
				bLine,
				aNames: ribbon === undefined ? [] : namesAt(ribbon.a, aLine),
				bNames: ribbon === undefined ? [] : namesAt(ribbon.b, bLine),
				matched: ribbon !== undefined,
			};
		});
	},
	ribbonCount: async () => (await pair.ribbons()).length,
	drawnLinks: async () => {
		const drawn: Array<[number, number]> = [];
		const seen = new Set<string>();
		for (const mode of await pair.modes()) {
			await pair.openMode(mode);
			for (const ribbon of await pair.ribbons()) {
				// A glued ribbon lists its ends in parallel arrays; the n-th left line
				// pairs with the n-th right line, and a shorter side is skipped.
				for (let at = 0; at < Math.min(ribbon.a.length, ribbon.b.length); at += 1) {
					const aLine = Number.parseInt(ribbon.a[at]?.line ?? "", 10);
					const bLine = Number.parseInt(ribbon.b[at]?.line ?? "", 10);
					if (!Number.isFinite(aLine) || !Number.isFinite(bLine)) continue;
					const key = `${aLine}:${bLine}`;
					if (seen.has(key)) continue;
					seen.add(key);
					drawn.push([aLine, bLine]);
				}
			}
		}

		return drawn;
	},
	confidenceOf: async (row) => findings.cell(row, "confidence"),
	topSignalOf: async (row) => row.topSignal,
	leftPanel: () => panelOf(report, "diff-column-a"),
	rightPanel: () => panelOf(report, "diff-column-b"),
});
