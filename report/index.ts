"use strict";

// ── THE REPORT (eu's View) ──────────────────────────────────────────────────
//
// The decided pairs become the two things a run leaves behind: the ESLint
// messages (through the shared frame, `@md-code/eslint-plugin/report/cli`) and
// the overview page (through the shared writer,
// `@md-code/eslint-plugin/report/html`). eu brings its own grouping, its own
// sentences and its own panels; the frame is the controller's.
//
// A group of duplicates is ONE message: the pairs it folds print nothing, and
// the page draws the group as one row with switchable members.

import * as path from "node:path";

import type { Match as EslintMatch } from "@md-code/eslint-plugin/report/cli";

import { scoringOf } from "@md-code/entities-uniqueness/config/defaults";
import type { MergedOptions } from "@md-code/entities-uniqueness/config/defaults";
import { dedupPairs } from "@md-code/entities-uniqueness/decision-maker";
import type { Match } from "@md-code/entities-uniqueness/decision-maker";
import type { Dropped } from "@md-code/entities-uniqueness/filter";
import { KIND } from "@md-code/entities-uniqueness/constants";
import type { NormalizedFileData } from "@md-code/entities-uniqueness/normalizer/types";
import { groupOfDuplicates } from "@md-code/entities-uniqueness/report/groups";
import type { GroupOfDuplicates } from "@md-code/entities-uniqueness/report/groups";
import { collectPairLanes } from "@md-code/entities-uniqueness/report/links/index";
import { groupMatches, pairIdOf, pairMatches } from "@md-code/entities-uniqueness/report/match";
import type { GroupMatch } from "@md-code/entities-uniqueness/report/match";
import { writePage } from "@md-code/entities-uniqueness/report/page";

/** What one run of the workflow leaves for the report step. */
export interface ReportInput {
	readonly root: string;
	readonly config: MergedOptions;
	readonly files: readonly NormalizedFileData[];
	readonly matches: readonly Match[];
	readonly dropped: readonly Dropped[];
}

/** The page path: a configured string is written against the lint root. */
const overviewOf = (config: MergedOptions, root: string): string | false => {
	const named = config.overviewPath;

	return typeof named === "string" && named !== "" ? path.resolve(root, named) : false;
};

/** The line every entity declares at, so a group can be placed at a member. */
const entityLines = (files: readonly NormalizedFileData[]): Map<string, number> => {
	const lines = new Map<string, number>();
	for (const file of files) for (const entity of file.entities) lines.set(`${entity.sourceFile}#${entity.name}`, entity.line);

	return lines;
};

/**
 * THE REPORT: groups, lanes, the page, and the messages ESLint prints. The
 * pairs are deduplicated once (one verdict per pair), the groups fold their own
 * pairs into one message, and every other pair keeps its own.
 */
export const reportOf = (input: ReportInput): { matches: EslintMatch[] } => {
	const scoring = scoringOf(input.config);
	const weights: Readonly<Record<string, number>> = Object.fromEntries(
		Object.entries(scoring.categories).map(([id, category]) => [id, category.weight]),
	);
	const thresholds = { error: scoring.threshold, warn: scoring.threshold };
	const matches = dedupPairs(input.matches);
	const entities = input.files.flatMap((file) => file.entities);
	const reportable = new Set(entities.map((entity) => entity.sourceFile));
	const lanes = collectPairLanes({
		root: input.root,
		matches,
		entities,
		ignoredMembers: input.config.ignoredMembers,
		scoring,
	});
	// A GROUP is several entities that FULLY duplicate each other: the fold runs
	// over the duplicate pairs only (a partial is not a copy of anything).
	const groups = groupOfDuplicates(
		matches
			.filter((match) => match.kind === KIND.Duplicate)
			.map((match) => ({ a: String(match.a.id ?? ""), b: String(match.b.id ?? ""), confidence: match.decision.confidence, tier: match.tier ?? "" })),
		scoring.threshold,
		input.config.groupMinMembers,
	);
	const placed: GroupMatch[] = groupMatches({ matches, groups, reportable, lanes, lines: entityLines(input.files) });
	const foldedIds = new Set(placed.flatMap((entry) => entry.foldedIds));
	const foldedMembers = new Set(placed.flatMap((entry) => entry.group.members));
	// A PAIR FOLDED INTO A GROUP PRINTS NOTHING: the group row is its only row.
	const kept = matches.filter((match) => !foldedIds.has(pairIdOf(match)) && !foldedMembers.has(String(match.a.id ?? "")));
	const keptGroups: GroupOfDuplicates[] = placed.map((entry) => entry.group);

	writePage(
		{
			root: input.root,
			files: input.files.length,
			entities,
			matches,
			dropped: input.dropped,
			groups: keptGroups,
			lanes,
			ignoredMembers: input.config.ignoredMembers,
			weights,
			thresholds,
		},
		overviewOf(input.config, input.root),
	);

	return { matches: [...pairMatches(kept), ...placed.map((entry) => entry.match)] };
};

export { overviewOf };
