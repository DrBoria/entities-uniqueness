// What this report hands the section that the section cannot know: the words it
// puts under a pair's code, the mode a pair opens on, and the board of a pair.
// Entities compare types, so a pair draws the two source columns compared by
// the pair's own lines.

import { SIGNALS } from "@md-code/entities-uniqueness/report/errorTypes/vocabulary/labels";
import { buildPairBoard } from "@md-code/sections/report";
import type { PairEngine, PairNote, ReportDecision, ReportPair } from "@md-code/sections/report";
import { percent } from "@md-code/utils/format";

/** What the terminal prints for the two sides of a pair. */
export const CLI_NOTE = "what the terminal prints for this pair";

/**
 * The tab that best explains WHY the two entities are connected: the signal with
 * the most semantic links (the ribbons), tie-broken by the applied signal score.
 * An alias pair has only an inheritance link, so it opens on Inheritance — not on
 * an empty Properties tab that shows "0%" and no ribbon.
 */
export const defaultMode = (pair: ReportPair | undefined, decision: ReportDecision | null | undefined): string => {
	const signals = decision?.signals ?? [];
	const scoreOf = (key: string): number => {
		const signal = signals.find((item) => item.key === key);

		return signal && signal.applied !== false ? (signal.score ?? 0) : 0;
	};

	let best = SIGNALS[0].key;
	let bestRank = -1;
	for (const item of SIGNALS) {
		const rank = (pair?.links?.[item.key]?.length ?? 0) * 1000 + scoreOf(item.key);
		if (rank > bestRank) {
			bestRank = rank;
			best = item.key;
		}
	}

	return best;
};

/** The signature line of the legend: the name tokens both entities are built from. */
export const signatureNote = (pair: ReportPair | undefined): PairNote | null => {
	const name = pair?.analysis?.signature?.name;
	if (!name) return null;
	const common = name.common ?? [];

	return {
		title: "tokens both names share",
		body: `name ${percent(name.score ?? 0, { sign: true })}${common.length > 0 ? ` (${common.join(" + ")})` : ""}`,
	};
};

/**
 * The pair engine: the two-column board of the pair's own lines.
 *
 * Entities are compared as types, so a pair draws its two source columns and
 * the notes of the run; no snapshot tree, no control-flow strip.
 */
export const engine: PairEngine = {
	lanes: (pair, mode, context) => buildPairBoard(pair, mode, context),
};
