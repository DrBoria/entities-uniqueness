// The Summary tab model: the counters the page shows for the EU run.

import type { PageModel } from "@md-code/utils/testing";

/** The counters of the Summary tab by key. */
export interface SummaryReading {
	readonly counters: Readonly<Record<string, number>>;
}

const numberOf = async (model: PageModel, testId: string, attribute: string): Promise<number> => {
	const value = Number(await model.attribute(testId, attribute));

	return Number.isFinite(value) ? value : 0;
};

/** Read the Summary counters: the findings counter and the three kind tiles. */
export const readSummary = async (model: PageModel): Promise<SummaryReading> => ({
	counters: {
		findings: await numberOf(model, "counter-findings", "data-value"),
		duplicate: await numberOf(model, "tile-duplicate", "data-count"),
		group: await numberOf(model, "tile-groupOfDuplicates", "data-count"),
		partial: await numberOf(model, "tile-duplicatedPart", "data-count"),
	},
});
