"use strict";

// THE PAIRS TO COMPARE: the pair set, produced as a JOIN over shared signs.
//
// A sign row is (key, entity, count). Two entities sharing one key are a pair to
// compare, so the pair set is this module's work — no blind double loop over
// every unordered pair. The key spelling lives in constants.ts, the value-tree
// kinds in matcher/values.ts.
//
// A pair carries only RAW GEOMETRY (which kind of extraction fact it could be,
// if any); the verdict is the decision-maker's, and nothing here scores. A pair
// is never excused here either: every rejection lives in `./index`, as one chain
// the matchers never see.

import { byNameIndex, directHeritage } from "@md-code/entities-uniqueness/matcher/inheritance";
import { memberNames, overlaps, typeAgreement } from "@md-code/entities-uniqueness/matcher/methods";
import type { NormalizedEntity } from "@md-code/entities-uniqueness/normalizer/types";
import { inheritSign, methodSign, SIGN, valueSign } from "@md-code/entities-uniqueness/constants";
import type { ValueNode } from "@md-code/entities-uniqueness/matcher/types";
import { splitWords } from "@md-code/utils/text";

/** Which join a pair came from: the geometry the matcher will read, not a verdict. */
export type PairKind = "subset" | "intersection" | "values" | "pair" | "alias";

/** The raw member geometry of one pair, kept for the page's own counters. */
export interface PairMetrics {
	readonly jaccard: number;
	readonly overlap: number;
	readonly sizeDiff: number;
	readonly inter: number;
	readonly union: number;
}

/** One pair the matchers may read. */
export interface Pair {
	readonly a: NormalizedEntity;
	readonly b: NormalizedEntity;
	readonly kind: PairKind;
	readonly rawMetrics: PairMetrics;
}

/** One sign row: a key, the entity that carries it, and how often. */
export interface SignRow {
	readonly key: string;
	readonly entity: string;
	readonly count: number;
}

/** The join's limits: which sign-joined pairs the filter hands to the matcher. */
export interface PairLimits {
	readonly subsetMinFields: number;
	readonly intersectionMaxSizeDiff: number;
	readonly intersectionMinOverlap: number;
	readonly intersectionMinShared: number;
	readonly maxPerEntity: number;
}

const round = (value: number): number => Math.round(value * 1000) / 1000;

/** Every comparable leaf of a value tree, by path (`list[0].id`). A ref or a function marker carries no value. */
const valueLeaves = (node: ValueNode | null | undefined, path = "", out: { path: string; leaf: string }[] = []): { path: string; leaf: string }[] => {
	if (node === null || node === undefined || typeof node !== "object") return out;
	if (node.kind === "unresolved" || node.kind === "function") return out;
	if (node.kind === "primitive" || node.kind === "opaque") {
		out.push({ path: path || "value", leaf: String(node.value ?? node.text) });

		return out;
	}
	if (node.kind === "array") (node.items ?? []).forEach((item, at) => valueLeaves(item, `${path}[${at}]`, out));
	if (node.kind === "object") for (const [name, item] of Object.entries(node.entries ?? {})) valueLeaves(item, `${path}.${name}`, out);

	return out;
};

/** A name's WORDS are keys too: `internalRepositoryFetchCustomer` and `fetchCustomer` share `fetch`/`customer`. */
const wordKeys = (name: string): string[] => splitWords(name).map((word) => word.toLowerCase());

/** One entity's sign rows: a member name, its words, a base name, a value leaf, a literal. */
const signRowsOf = (entity: NormalizedEntity, ignored: ReadonlySet<string> = new Set()): SignRow[] => {
	const view = memberNames(entity, [...ignored]);
	const counts = new Map<string, number>();
	const bump = (key: string): void => {
		counts.set(key, (counts.get(key) ?? 0) + 1);
	};
	for (const name of [...view.properties, ...view.methods]) {
		bump(methodSign(name));
		for (const word of wordKeys(name)) bump(methodSign(word));
	}
	for (const word of wordKeys(entity.name)) bump(methodSign(word));
	for (const base of directHeritage(entity)) bump(inheritSign(base));
	for (const leaf of valueLeaves(entity.valueTree)) {
		bump(valueSign(leaf.path, leaf.leaf));
		// The same leaf under a renamed path: a deep copy with every key renamed
		// still holds the same values, and the values are what identify it.
		bump(valueSign("", leaf.leaf));
	}
	for (const value of entity.values ?? []) bump(valueSign("values", String(value)));

	return [...counts].map(([key, count]) => ({ key, entity: entity.id, count }));
};

/** The members of one entity, ignores applied — the set the pair geometry uses. */
const memberSet = (entity: NormalizedEntity, ignored: ReadonlySet<string>): Set<string> => {
	const view = memberNames(entity, [...ignored]);

	return new Set<string>([...view.properties, ...view.methods]);
};

/** The pair's raw member geometry — what the decision-maker's kind reads. */
const geometryOf = (a: NormalizedEntity, b: NormalizedEntity, ignored: ReadonlySet<string>) => {
	const A = memberSet(a, ignored);
	const B = memberSet(b, ignored);
	const shared = overlaps(A, B);

	return {
		A,
		B,
		rawMetrics: {
			jaccard: round(shared.jaccard),
			overlap: round(shared.overlap),
			sizeDiff: Math.abs(A.size - B.size),
			inter: shared.inter,
			union: shared.union,
		},
	};
};

/** The pair's extraction geometry, or null: a subset, or a comparable intersection with one agreeing type. */
const factOf = (
	a: NormalizedEntity,
	b: NormalizedEntity,
	ignored: ReadonlySet<string>,
	limits: PairLimits,
): { kind: "subset" | "intersection"; rawMetrics: PairMetrics } | null => {
	const { A, B, rawMetrics } = geometryOf(a, b, ignored);
	const contained = (small: ReadonlySet<string>, big: ReadonlySet<string>): boolean => small.size > 0 && small.size < big.size && [...small].every((name) => big.has(name));
	if (contained(A, B) && A.size >= limits.subsetMinFields) return { kind: "subset", rawMetrics };
	if (contained(B, A) && B.size >= limits.subsetMinFields) return { kind: "subset", rawMetrics };
	if (rawMetrics.sizeDiff > limits.intersectionMaxSizeDiff || rawMetrics.overlap < limits.intersectionMinOverlap) return null;
	if (rawMetrics.inter < limits.intersectionMinShared) return null;
	const same = typeAgreement(memberNames(a, [...ignored]), memberNames(b, [...ignored])).same;

	return same.length > 0 ? { kind: "intersection", rawMetrics } : null;
};

/**
 * PAIRS TO COMPARE: every pair of entities that shares a sign key, capped. One
 * entity may meet at most `maxPerEntity` partners — the ones it shares the MOST
 * keys with — because a popular key (`id`) or a common base would otherwise hand
 * back thousands of pairs. An alias pair (`type X = Y`) shares no key with its
 * target, so it is added directly.
 */
const pairsToCompare = (
	entities: readonly NormalizedEntity[],
	rows: readonly SignRow[],
	options: { readonly ignoredMembers: readonly string[]; readonly limits: PairLimits },
): Pair[] => {
	const ignored = new Set<string>(options.ignoredMembers);
	const at = new Map<string, number>();
	entities.forEach((entity, index) => at.set(entity.id, index));
	const groups = new Map<string, Set<number>>();
	for (const row of rows) {
		const index = at.get(row.entity);
		if (index === undefined) continue;
		const known = groups.get(row.key);
		if (known === undefined) groups.set(row.key, new Set([index]));
		else known.add(index);
	}
	const shared = new Map<number, Map<number, number>>();
	const valueShared = new Map<number, Map<number, number>>();
	const bump = (i: number, j: number, isValue: boolean): void => {
		const partners = shared.get(i);
		if (partners === undefined) shared.set(i, new Map([[j, 1]]));
		else partners.set(j, (partners.get(j) ?? 0) + 1);
		if (!isValue) return;
		const values = valueShared.get(i);
		if (values === undefined) valueShared.set(i, new Map([[j, 1]]));
		else values.set(j, (values.get(j) ?? 0) + 1);
	};
	for (const [key, members] of groups) {
		const isValue = key.startsWith(`${SIGN.Value}:`);
		const list = [...members];
		for (let i = 0; i < list.length; i += 1)
			for (let j = i + 1; j < list.length; j += 1) {
				bump(list[i], list[j], isValue);
				bump(list[j], list[i], isValue);
			}
	}
	const cap = Math.max(1, options.limits.maxPerEntity);
	const kept = new Set<string>();
	for (const [i, partners] of shared) {
		const top = [...partners].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, cap);
		for (const [j] of top) kept.add(i < j ? `${i}::${j}` : `${j}::${i}`);
	}
	const pairs: Pair[] = [];
	for (const key of [...kept].map((pair) => pair.split("::").map(Number)).sort((x, y) => x[0] - y[0] || x[1] - y[1])) {
		const [i, j] = key;
		const a = entities[i];
		const b = entities[j];
		if (a === undefined || b === undefined) continue;
		const extraction = factOf(a, b, ignored, options.limits);
		if (extraction !== null) {
			pairs.push({ a, b, ...extraction });

			continue;
		}
		// A joined pair with no extraction geometry is still a pair the matcher must
		// judge: values are the strongest identity, and a store-model copy or an
		// identical shape hides behind mismatched member geometry.
		const values = (valueShared.get(i)?.get(j) ?? 0) > 0;
		pairs.push({ a, b, kind: values ? "values" : "pair", rawMetrics: geometryOf(a, b, ignored).rawMetrics });
	}
	// An alias shares no key with its target (`type X = Y`), yet it is a pair the
	// matchers read: `aliasOf` is looked up directly.
	const seen = new Set(pairs.map((pair) => `${pair.a.id}::${pair.b.id}`));
	const byName = byNameIndex(entities) as Map<string, NormalizedEntity[]>;
	for (const entity of entities)
		for (const target of (entity.aliasOf !== null && entity.aliasOf !== undefined ? byName.get(entity.aliasOf) ?? [] : []))
			if (!seen.has(`${entity.id}::${target.id}`)) {
				seen.add(`${entity.id}::${target.id}`);
				pairs.push({ a: entity, b: target, kind: "alias", rawMetrics: { jaccard: 0, overlap: 0, sizeDiff: 0, inter: 0, union: 0 } });
			}

	return pairs;
};

export { factOf, geometryOf, pairsToCompare, signRowsOf, valueLeaves };
