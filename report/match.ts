"use strict";

// ── THE RULE'S OWN MESSAGES ─────────────────────────────────────────────────
//
// One match per duplicate pair: the sentence the decision-maker wrote, at the
// declaration of side A. A group of duplicates is ONE match: its message names
// every pair inside it and the correspondences the page draws as lanes, built
// from the SAME `linksBySignal` answer the page uses, so the console and the
// browser cannot word it differently.
//
// The frame — where a message is placed and how ESLint prints it — is
// `@md-code/eslint-plugin/report/cli`; this module only says WHAT was matched.

import type { Match as EslintMatch } from "@md-code/eslint-plugin/report/cli";

import { CODE, KIND } from "@md-code/entities-uniqueness/constants";
import type { Match } from "@md-code/entities-uniqueness/decision-maker";
import type { NormalizedEntity } from "@md-code/entities-uniqueness/normalizer/types";
import { groupConnectionsOf, groupMessageOf } from "@md-code/entities-uniqueness/report/group-message";
import type { GroupLinkSource } from "@md-code/entities-uniqueness/report/group-message";
import type { PairLanes } from "@md-code/entities-uniqueness/report/links/index";
import { pairKeyOf } from "@md-code/entities-uniqueness/report/links/table";
import { planGroup } from "@md-code/entities-uniqueness/report/user-report/data/group-plan";
import type { GroupPlan, PlanRow } from "@md-code/entities-uniqueness/report/user-report/data/group-plan";
import type { GroupOfDuplicates } from "@md-code/entities-uniqueness/report/groups";

/** The message id a match's kind prints under. */
const codeOfKind = (kind: string | null): string => (kind === KIND.DuplicatedPart ? CODE.DuplicatedPart : CODE.Duplicate);

/** The entity identity the group plan names: `path#name`. */
const entityIdOf = (entity: NormalizedEntity): string => `${entity.sourceFile}#${entity.name}`;

/** The page's own identity of one pair: the key the group plan folds. */
const pairIdOf = (match: Match): string =>
	`${CODE.Duplicate}:${String(match.a.sourceFile ?? "")}#${String(match.a.name ?? "")}=>${String(match.b.sourceFile ?? "")}#${String(match.b.name ?? "")}`;

const lineOf = (entity: { readonly line?: number }): number => entity.line ?? 1;

/** One ESLint message per decided pair, filed at side A's declaration. */
const pairMatches = (matches: readonly Match[]): EslintMatch[] =>
	matches.map((match) => ({
		file: String(match.a.sourceFile ?? ""),
		line: lineOf(match.a),
		column: 1,
		endLine: lineOf(match.a),
		endColumn: 1,
		messageId: codeOfKind(match.kind),
		data: { reason: match.reason },
	}));

/** What the group plan reads: the kept pairs, in the page's own shape. */
const planRowsOf = (matches: readonly Match[]): PlanRow[] =>
	matches.map((match) => ({
		id: pairIdOf(match),
		kind: match.kind,
		...(match.tier === null ? {} : { tier: match.tier }),
		score: match.decision.score,
		left: { path: String(match.a.sourceFile ?? ""), name: String(match.a.name ?? "") },
		right: { path: String(match.b.sourceFile ?? ""), name: String(match.b.name ?? "") },
	}));

/** The lanes of one group's pair, resolved once and read by every consumer. */
const sourcesOfPlan = (matches: readonly Match[], plan: GroupPlan, lanes: ReadonlyMap<string, PairLanes>): GroupLinkSource[] => {
	const sources: GroupLinkSource[] = [];
	for (const tab of plan.tabs) {
		const match = matches.find((entry) => pairIdOf(entry) === tab.pairId);
		if (match === undefined) continue;
		const pairLanes = lanes.get(pairKeyOf(match.a, match.b));
		if (pairLanes === undefined) continue;
		sources.push({ leftPath: String(match.a.sourceFile ?? ""), rightPath: String(match.b.sourceFile ?? ""), links: pairLanes.links });
	}

	return sources;
};

/** One group's message, built from its own pairs. */
const groupMessageOfPlan = (matches: readonly Match[], plan: GroupPlan, lanes: ReadonlyMap<string, PairLanes>): string =>
	groupMessageOf({ connections: groupConnectionsOf(sourcesOfPlan(matches, plan, lanes)) });

/** A placed group: the record the page draws and the one message the console prints. */
export interface GroupMatch {
	readonly group: GroupOfDuplicates;
	readonly match: EslintMatch;
	readonly foldedIds: readonly string[];
}

/**
 * Every group as one message: the group's pairs are folded into it, and the
 * message is filed at its anchor when the linter visits that file, else at the
 * first member it visits. A group with no visited member has nowhere to print,
 * so it is not a message at all.
 */
const groupMatches = (input: {
	readonly matches: readonly Match[];
	readonly groups: readonly GroupOfDuplicates[];
	readonly reportable: ReadonlySet<string>;
	readonly lanes: ReadonlyMap<string, PairLanes>;
	readonly lines: ReadonlyMap<string, number>;
}): GroupMatch[] => {
	const planned = planRowsOf(input.matches);
	const out: GroupMatch[] = [];
	const pathOf = (member: string): string => member.slice(0, Math.max(0, member.lastIndexOf("#")));
	for (const group of input.groups) {
		const plan = planGroup({ members: group.members, canonical: group.canonical }, planned);
		if (plan === null) continue;
		const place = [plan.anchor, ...plan.tabs.map((tab) => tab.member)].find((member) => input.reportable.has(pathOf(member)));
		if (place === undefined) continue;
		const file = pathOf(place);
		const line = input.lines.get(place) ?? 1;
		const message = groupMessageOfPlan(input.matches, plan, input.lanes);
		out.push({
			group,
			foldedIds: plan.foldedIds,
			match: { file, line, column: 1, endLine: line, endColumn: 1, messageId: CODE.GroupOfDuplicates, data: { reason: message } },
		});
	}

	return out;
};

export { codeOfKind, entityIdOf, groupMatches, groupMessageOfPlan, pairIdOf, pairMatches, planRowsOf };
