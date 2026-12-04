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
// stores (a, b) with no direction — a finding says the same thing in both files,
// each side "is a duplicate of" the other — so the graph is the only place a
// direction can come from. A group with no strict hub (a mutual pair, a clique, an
// even ring) is not "the copies of one entity": it is several entities that
// coincide, and the answer to it is to extract their common shape into a new one.
//
// THE FLOOR IS THE WARN CUT. A group is built from the pairs the build itself kept
// as findings, and 0.35 of confidence is the lowest of those; a pair below it is
// noise, and a chain of noise pairs would otherwise glue unrelated entities into
// one mega group through sheer length.

import { createUnionFind } from "@md-code/utils/algos";

import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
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

/** The members of one component, in name order, and the pairs that joined them. */
const componentOf = (pairs: GroupPair[]): { members: string[]; pairs: GroupPair[] } => {
	const members = [...new Set(pairs.flatMap((pair) => [pair.a, pair.b]))].sort();

	return { members, pairs };
};

/**
 * The canonical member: the strict maximum of partners inside the group, or null
 * when two members share the maximum (or there is only one edge to share).
 */
const canonicalOf = (members: string[], pairs: GroupPair[]): string | null => {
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
const suggestionOf = (members: string[], canonical: string | null): GroupSuggestion | null => {
	if (members.length < 2) return null;

	return canonical === null ? "extract" : "keep";
};

/**
 * THE GROUPS: `union` over the pairs at or above `floor` (the warn cut by
 * default), one group per connected component, canonical and suggestion included.
 * Sorted by size, then by first member, so the report is stable across runs.
 */
const groupOfDuplicates = (pairs: readonly GroupPair[], floor: number = DEFAULTS.thresholds.warn): GroupOfDuplicates[] => {
	const kept = (pairs || []).filter((pair) => (pair.confidence || 0) >= floor);
	const idOf = new Map<string, number>();
	for (const pair of kept) {
		for (const name of [pair.a, pair.b]) if (!idOf.has(name)) idOf.set(name, idOf.size);
	}
	const uf = createUnionFind(idOf.size);
	for (const pair of kept) uf.union(idOf.get(pair.a) ?? 0, idOf.get(pair.b) ?? 0);
	const byRoot = new Map<number, GroupPair[]>();
	for (const pair of kept) {
		const root = uf.find(idOf.get(pair.a) ?? 0);
		const group = byRoot.get(root);
		if (group) group.push(pair);
		else byRoot.set(root, [pair]);
	}

	const groups: GroupOfDuplicates[] = [];
	for (const groupPairs of byRoot.values()) {
		const { members, pairs: own } = componentOf(groupPairs);
		const canonical = canonicalOf(members, own);
		groups.push({ members, canonical, pairs: own, suggestion: suggestionOf(members, canonical) });
	}

	return groups.sort((left, right) => right.members.length - left.members.length || left.members[0].localeCompare(right.members[0]));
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
