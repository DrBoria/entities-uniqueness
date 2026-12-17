"use strict";

// ── THE OVERVIEW PAGE ───────────────────────────────────────────────────────
//
// The page is written through the ONE writer every md-code rule uses
// (`@md-code/eslint-plugin/report/html`): eu brings its payload, its title, the
// payload id its script reads and its prebuilt UI bundle. The React app under
// `report/user-report/src` is the page's UI; nothing here writes HTML itself.
//
// The page is written on every run with `overviewPath` set, warm ones included.
// Its spans are the normalizer's own, so a warm run never reads a source file.
// A page that cannot be written is one sentence on stderr — the lint result is
// the rule's job, the page is a courtesy.

import { logError } from "@md-code/eslint-plugin/report/cli";
import { PAGE_WRITE_FAILED, writePage as writeSharedPage } from "@md-code/eslint-plugin/report/html";

import { DEFAULT_THRESHOLDS, DEFAULT_WEIGHTS } from "@md-code/entities-uniqueness/config/defaults";
import type { Match } from "@md-code/entities-uniqueness/decision-maker";
import type { Dropped } from "@md-code/entities-uniqueness/filter";
import type { NormalizedEntity } from "@md-code/entities-uniqueness/normalizer/types";
import { getBundle } from "@md-code/entities-uniqueness/report/user-report/build/bundle";
import { collectOverviewData } from "@md-code/entities-uniqueness/report/user-report/data/collect";
import type { PairLanes } from "@md-code/entities-uniqueness/report/links/index";
import type { GroupOfDuplicates } from "@md-code/entities-uniqueness/report/groups";

/** What one run can say about the project, in the shape the page's collector reads. */
export interface PageResult {
	readonly root: string;
	readonly files: number;
	readonly entities: readonly NormalizedEntity[];
	readonly matches: readonly Match[];
	readonly dropped: readonly Dropped[];
	readonly groups: readonly GroupOfDuplicates[];
	readonly lanes: ReadonlyMap<string, PairLanes>;
	readonly ignoredMembers: readonly string[];
	readonly weights: Readonly<Record<string, number>>;
	readonly thresholds: Readonly<{ error: number; warn: number }>;
}

/** The tuning the page prints: the run's own when it has one, the defaults otherwise. */
const tuningOf = (result: PageResult): { weights: Readonly<Record<string, number>>; thresholds: Readonly<{ error: number; warn: number }> } => ({
	weights: result.matches[0]?.decision.weights ?? result.weights ?? DEFAULT_WEIGHTS,
	thresholds: result.matches[0]?.decision.thresholds ?? result.thresholds ?? DEFAULT_THRESHOLDS,
});

/** The page, when a path is configured; `null` when the run writes none. */
export const writePage = (result: PageResult, overviewPath: string | false | null | undefined): string | null => {
	if (!overviewPath) return null;
	const tuning = tuningOf(result);
	const payload = collectOverviewData({
		comp: {
			files: result.files,
			entityCount: result.entities.length,
			entities: result.entities,
			matches: result.matches,
			dropped: result.dropped,
			groupsOfDuplicates: result.groups,
			pairLanes: result.lanes,
			ignoredMembers: result.ignoredMembers,
			weights: tuning.weights,
			thresholds: tuning.thresholds,
		},
		repoRoot: result.root,
		config: { ignoredMembers: result.ignoredMembers, weights: tuning.weights, thresholds: tuning.thresholds, overviewPath },
		catalogPath: null,
		generatedAt: new Date().toISOString(),
	});
	const repoName = String((payload as { meta?: { repoName?: unknown } }).meta?.repoName ?? "");
	try {
		return writeSharedPage(overviewPath, {
			data: payload,
			bundle: getBundle(),
			title: `Entities uniqueness — ${repoName}`,
			payloadId: "utils-data",
		}).path;
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error ?? "");
		logError(reason ? `${PAGE_WRITE_FAILED} (${overviewPath}): ${reason}` : `${PAGE_WRITE_FAILED} (${overviewPath})`);

		return null;
	}
};
