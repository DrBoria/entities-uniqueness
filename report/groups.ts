"use strict";

// ── GROUP OF DUPLICATES ─────────────────────────────────────────────────────
// THREE IDEAS, AND ONLY ONE OF THEM IS THIS FILE'S:
//
//   duplicates            "X duplicates Y" — one pair, and the pair has a canonical
//                         side. Compare/index decides it; this file never re-decides.
//   group of duplicates   SEVERAL entities that duplicate each other. The pairs are
//                         an undirected graph, and a connected component of it is a
//                         group: A≈B with B≈C is one group of three, never two pairs.
//   partials              two entities that share part of their shape without being
//                         the same thing. Not a group: nothing is a copy of anything.
//
// A GROUP NEEDS A CANONICAL, OR A REPAIR. The canonical is the member the others
// point at: the one with the most partners INSIDE the group (a hub). `eu_pairs`
// stores (a, b) with no direction — a match says the same thing in both files,
// each side "is a duplicate of" the other — so the graph is the only place a
// direction can come from. A group with no strict hub (a mutual pair, a clique, an
// even ring) is not "the copies of one entity": it is several entities that
// coincide, and the answer to it is to extract their common shape into a new one.
//
// THE FLOOR IS THE WARN CUT. A group is built from the pairs the build itself kept
// as matches, and 0.35 of confidence is the lowest of those; a pair below it is
// noise, and a chain of noise pairs would otherwise glue unrelated entities into
// one mega group through sheer length.

import { groupsOf } from "@md-code/utils/algos";

import { DEFAULT_THRESHOLDS, GROUP_MIN_MEMBERS } from "@md-code/entities-uniqueness/config/defaults";
import type { GroupSuggestion } from "@md-code/entities-uniqueness/constants";

/** One pair, as much of it as grouping reads: both ends and the verdict's weight. */
type GroupPair = { a: string; b: string; confidence: number; tier: string };

/** Several entities that duplicate each other, and what to do about them. */
type GroupOfDuplicates = {
	members: string[];
	canonical: string | null;
	pairs: GroupPair[];
	suggestion: GroupSuggestion | null;
};

/**
 * The canonical member: the strict maximum of partners inside the group, or null
 * when two members share the maximum (or there is only one edge to share).
 */
const canonicalOf = (members: readonly string[], pairs: readonly GroupPair[]): string | null => {
	const partners = new Map<string, number>(members.map((member) => [member, 0]));
	for (const pair of pairs) {
		partners.set(pair.a, (partners.get(pair.a) ?? 0) + 1);
		partners.set(pair.b, (partners.get(pair.b) ?? 0) + 1);
	}
	const ranked = [...partners].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
	if (ranked.length < 2 || ranked[0][1] <= ranked[1][1]) return null;

	return ranked[0][0];
};

/** The verdict for a group: a canonical member is kept, none means extract. */
const suggestionOf = (members: readonly string[], canonical: string | null): GroupSuggestion | null => {
	if (members.length < 2) return null;

	return canonical === null ? "extract" : "keep";
};

/**
 * THE GROUPS: the shared component rule over the pairs at or above `floor` (the
 * warn cut by default), keeping the components of at least `minMembers` members.
 * The shared function owns WHAT a group is (connected members, largest first);
 * this file still owns the canonical — the strict hub of the group, or none when
 * two members share the maximum — and the suggestion that follows from it.
 */
const groupOfDuplicates = (
	pairs: readonly GroupPair[],
	floor: number = DEFAULT_THRESHOLDS.warn,
	minMembers: number = GROUP_MIN_MEMBERS,
): GroupOfDuplicates[] => {
	const kept = (pairs || []).filter((pair) => (pair.confidence || 0) >= floor);
	const edges = kept.map((pair) => ({ a: pair.a, b: pair.b, score: pair.confidence }));

	return groupsOf(edges, minMembers).map((group) => {
		const members = new Set(group.members);
		const own = kept.filter((pair) => members.has(pair.a) && members.has(pair.b));
		const canonical = canonicalOf(group.members, own);

		return { members: [...group.members], canonical, pairs: own, suggestion: suggestionOf(group.members, canonical) };
	});
};

/** The rows `eu_groups` stores: the same groups, with members and pairs as JSON. */
const groupRecords = (groups: readonly GroupOfDuplicates[]): { id: string; members: string; canonical: string | null; pairs: string; suggestion: GroupSuggestion | null }[] =>
	groups.map((group, at) => ({
		id: `group:${at + 1}`,
		members: JSON.stringify(group.members),
		canonical: group.canonical,
		pairs: JSON.stringify(group.pairs.map((pair) => ({ a: pair.a, b: pair.b, confidence: pair.confidence, tier: pair.tier }))),
		suggestion: group.suggestion,
	}));

export { canonicalOf, groupOfDuplicates, groupRecords, suggestionOf };
export type { GroupOfDuplicates, GroupPair };
