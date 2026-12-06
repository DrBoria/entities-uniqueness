"use strict";

import { PAGE_KIND, TIER } from "@md-code/entities-uniqueness/constants";

// ── ONE GROUP OF DUPLICATES, AS ONE ROW ─────────────────────────────────────
//
// A group is EVERY duplicate pair among the same set of declarations — the
// anchor's pairs and the pairs between two non-anchor members alike. The page
// shows one row for it: the engine's anchor on the left, every other member
// switchable on the right. This plan says which pairs the row absorbs and which
// pair each switch opens. A member joined to the anchor only through another
// member opens the strongest pair that still connects it to the group, and the
// tab says it is not a direct pair.

/** The two sides a page finding names: an entity id is `path#name`. */
export interface PlanPlace {
	readonly path?: string | null;
	readonly name?: string | null;
}

/** The page finding fields a group plan reads. */
export interface PlanFinding {
	readonly id: string;
	readonly kind?: string;
	readonly tier?: string;
	readonly score?: number | null;
	readonly left?: PlanPlace | null;
	readonly right?: PlanPlace | null;
}

/** The engine's own group: its members and, when it has one, its anchor. */
export interface PlanGroupInput {
	readonly members: readonly string[];
	readonly canonical?: string | null;
}

/** One switchable member tab: the pair it opens, and whether it joins the anchor. */
export interface GroupTab {
	readonly member: string;
	readonly pairId: string;
	readonly score: number | null;
	readonly direct: boolean;
}

/** What one group row absorbs, and what each of its tabs opens. */
export interface GroupPlan {
	readonly anchor: string;
	readonly tabs: readonly GroupTab[];
	readonly foldedIds: readonly string[];
	readonly chosen: GroupTab;
	readonly score: number | null;
	readonly hasError: boolean;
}

interface GroupEdge {
	readonly finding: PlanFinding;
	readonly a: string;
	readonly b: string;
}

const placeId = (place?: PlanPlace | null): string => (place ? `${place.path ?? ""}#${place.name ?? ""}` : "");

/** Every duplicate pair whose TWO sides are members of this group. */
const edgesOf = (input: PlanGroupInput, findings: readonly PlanFinding[]): readonly GroupEdge[] => {
	const members = new Set(input.members);

	return findings
		.filter((finding) => finding.kind === PAGE_KIND.Duplicate)
		.map((finding) => ({ finding, a: placeId(finding.left), b: placeId(finding.right) }))
		.filter((edge) => edge.a !== edge.b && members.has(edge.a) && members.has(edge.b));
};

/** The strongest edge of a list — a member joined through another one opens this. */
const strongestOf = (edges: readonly GroupEdge[]): GroupEdge | undefined =>
	edges.reduce<GroupEdge | undefined>(
		(best, edge) => (best === undefined || (edge.finding.score ?? 0) > (best.finding.score ?? 0) ? edge : best),
		undefined,
	);

/** The weakest tab of a list — the group row shows it on the right. */
const weakestOf = (tabs: readonly GroupTab[]): GroupTab =>
	tabs.reduce((weakest, tab) => ((tab.score ?? 0) < (weakest.score ?? 0) ? tab : weakest));

/** One tab per non-anchor member: its direct pair, or the strongest connecting one. */
const tabsOf = (anchor: string, input: PlanGroupInput, edges: readonly GroupEdge[]): readonly GroupTab[] => {
	const tabs: GroupTab[] = [];
	for (const member of input.members) {
		if (member === anchor) continue;
		const incident = edges.filter((edge) => edge.a === member || edge.b === member);
		const direct = incident.find((edge) => edge.a === anchor || edge.b === anchor);
		const edge = direct ?? strongestOf(incident);
		if (edge === undefined) continue;
		const raw = edge.finding.score;
		const score = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
		tabs.push({ member, pairId: edge.finding.id, score, direct: direct !== undefined });
	}

	return tabs;
};

/**
 * The row plan for one engine group: the anchor, every other member as a tab,
 * every intra-group pair as folded. `null` when no pair joins the group to its
 * anchor, so the caller keeps the old row instead of inventing one.
 */
const planGroup = (input: PlanGroupInput, findings: readonly PlanFinding[]): GroupPlan | null => {
	const anchor = input.canonical ?? input.members[0];
	if (anchor === undefined) return null;
	const edges = edgesOf(input, findings);
	const tabs = tabsOf(anchor, input, edges);
	if (tabs.length === 0) return null;

	const direct = tabs.filter((tab) => tab.direct);
	const chosen = weakestOf(direct.length > 0 ? direct : tabs);
	const scores = (direct.length > 0 ? direct : tabs)
		.map((tab) => tab.score)
		.filter((score): score is number => score !== null);

	return {
		anchor,
		tabs,
		foldedIds: edges.map((edge) => edge.finding.id),
		chosen,
		score: scores.length > 0 ? Math.min(...scores) : null,
		hasError: edges.some((edge) => edge.finding.tier === TIER.Error),
	};
};

export { planGroup };
