// THE SUMMARY: the counters across the top, the kind tiles under them and the
// thresholds the run used. Every number here is the number the page wrote.

import { numberOf, type ReportPage } from "@md-code/entities-uniqueness/tests/Model/page";

/** One kind tile of the summary. */
export interface SummaryTile {
	kind: string;
	count: number;
	error: number;
	warning: number;
	thresholdError: string;
	thresholdWarning: string;
}

/** The tier a tile count can be asked for. */
export type TileTier = "error" | "warning";

/** The summary, as a test drives it. */
export interface SummaryModel {
	/** The kind tiles, in reading order. */
	tiles(): Promise<SummaryTile[]>;
	/** One tile by kind, or `null` when the page does not draw it. */
	tile(kind: string): Promise<SummaryTile | null>;
	/** One tile's count: its total, or the count of one tier. */
	tileCount(kind: string, tier?: TileTier): Promise<number | null>;
	/** The thresholds the run used, as the tiles print them. */
	thresholds(): Promise<{ error: string; warning: string }>;
}

const readTile = async (report: ReportPage, kind: string): Promise<SummaryTile | null> => {
	const testId = `tile-${kind}`;
	if ((await report.find(testId).count()) === 0) return null;

	return {
		kind,
		count: numberOf(await report.attribute(testId, "data-count")),
		error: numberOf(await report.attribute(testId, "data-error")),
		warning: numberOf(await report.attribute(testId, "data-warning")),
		thresholdError: (await report.attribute(testId, "data-threshold-error")) ?? "",
		thresholdWarning: (await report.attribute(testId, "data-threshold-warning")) ?? "",
	};
};

/** A model over the summary screen of one report page. */
export const createSummary = (report: ReportPage): SummaryModel => {
	const kinds = async (): Promise<string[]> => {
		const found: string[] = [];
		for (const node of await report.page.locator('[data-testid^="tile-"]').all()) {
			const testId = (await node.getAttribute("data-testid")) ?? "";
			if (testId.startsWith("tile-")) found.push(testId.slice("tile-".length));
		}

		return found;
	};

	const tile = async (kind: string): Promise<SummaryTile | null> => readTile(report, kind);

	return {
		tiles: async () => {
			const tiles: SummaryTile[] = [];
			for (const kind of await kinds()) {
				const found = await tile(kind);
				if (found !== null) tiles.push(found);
			}

			return tiles;
		},
		tile,
		tileCount: async (kind, tier) => {
			const found = await tile(kind);
			if (found === null) return null;

			return tier === "error" ? found.error : tier === "warning" ? found.warning : found.count;
		},
		thresholds: async () => {
			const [first] = await kinds();
			const found = first === undefined ? null : await tile(first);

			return {
				error: found?.thresholdError ?? "",
				warning: found?.thresholdWarning ?? "",
			};
		},
	};
};
