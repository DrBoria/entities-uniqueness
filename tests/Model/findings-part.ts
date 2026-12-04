// THE PARTIAL VIEW: a fragment that is a share of a larger shape. The model opens
// the pair and answers which part of the two sides the page says they share.

import type { FindingRow, FindingsModel } from "@md-code/entities-uniqueness/tests/Model/findings";
import type { PairPanelModel, Ribbon } from "@md-code/entities-uniqueness/tests/Model/pair-panel";

/** What one partial row shares with its target, as the panel states it. */
export interface SharedPart {
	/** The verdict sentence of the pair. */
	message: string;
	/** The names the ribbons of the "same" tone join. */
	names: string[];
}

/** The partial view, as a test drives it. */
export interface FindingsPartModel {
	/** Open the row and read the part the page says the two sides share. */
	sharedPartOf(row: FindingRow): Promise<SharedPart>;
	/** The tones of every ribbon the board drew. */
	ribbonTones(): Promise<string[]>;
}

/** A model over the partial view of one report page. */
export const createFindingsPart = (findings: FindingsModel, pair: PairPanelModel): FindingsPartModel => ({
	sharedPartOf: async (row) => {
		await findings.clickRow(row.a, row.b);
		const ribbons: Ribbon[] = await pair.ribbons();
		const names: string[] = [];
		for (const ribbon of ribbons) {
			if (ribbon.tone !== "same") continue;
			names.push(...ribbon.a.map((end) => end.name).filter((name) => name !== ""));
		}

		return { message: await pair.message(), names };
	},
	ribbonTones: async () => (await pair.ribbons()).map((ribbon) => ribbon.tone),
});
