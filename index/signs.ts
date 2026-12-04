"use strict";

// THE PAIRS TO COMPARE: the pair set, produced as a JOIN over shared signs.
//
// A sign row is (path, key, entity, count). Two entities sharing one key are a
// pair to compare, so the pair set is the SQL index's work — the blind double loop
// over every unordered pair is gone. The key spelling lives in constants.ts, the
// value-tree kinds in matcher/values.ts.
//
// A pair carries only RAW GEOMETRY (which kind of extraction fact it could be,
// if any); the verdict is the decision-maker's, and nothing here scores.

import { byNameIndex, directHeritage } from "@md-code/entities-uniqueness/matcher/inheritance";
import { memberNames, overlaps, typeFacts } from "@md-code/entities-uniqueness/matcher/methods";
import { SIGN, inheritSign, methodSign, valueSign } from "@md-code/entities-uniqueness/constants";
import { sameSymbol } from "@md-code/entities-uniqueness/filter/same-symbol";
import { splitWords } from "@md-code/utils/text";

const round = (n) => Math.round(n * 1000) / 1000;

/** Every comparable leaf of a value tree, by path (`list[0].id`). A ref or a
 *  function marker carries no value and is skipped. */
const valueLeaves = (node, path = "", out = []) => {
	if (node == null || typeof node !== "object" || node.kind === "unresolved" || node.kind === "function") return out;
	if (node.kind === "primitive" || node.kind === "opaque") out.push({ path: path || "value", leaf: String(node.value ?? node.text) });
	else if (node.kind === "array") (node.items || []).forEach((item, at) => valueLeaves(item, `${path}[${at}]`, out));
	else if (node.kind === "object")
		for (const [name, item] of Object.entries(node.entries || {})) valueLeaves(item, `${path}.${name}`, out);

	return out;
};

/** A name's WORDS are keys too: `internalRepositoryFetchCustomer` and
 *  `fetchCustomer` share `fetch`/`customer` even though no member name does. */
const wordKeys = (name: string): string[] => splitWords(name).map((word) => word.toLowerCase());

/** One entity's sign rows: a member name, its words, a base name, a value leaf
 *  (by path and by content), a literal. */
const signRowsOf = (entity, ignored = new Set<string>()) => {
	const view = memberNames(entity, [...ignored]);
	const counts = new Map<string, number>();
	const bump = (key) => counts.set(key, (counts.get(key) ?? 0) + 1);
	for (const name of [...view.properties, ...view.methods]) {
		bump(methodSign(name));
		for (const word of wordKeys(name)) bump(methodSign(word));
	}
	for (const word of wordKeys(entity.name || "")) bump(methodSign(word));
	for (const base of directHeritage(entity)) bump(inheritSign(base));
	for (const leaf of valueLeaves(entity.valueTree ?? null)) {
		bump(valueSign(leaf.path, leaf.leaf));
		// The same leaf under a renamed path: a deep copy with every key renamed
		// still holds the same values, and the values are what identify it.
		bump(valueSign("", leaf.leaf));
	}
	for (const value of entity.values ?? []) bump(valueSign("values", String(value)));

	return [...counts].map(([key, count]) => ({ key, entity: entity.id, count }));
};

/** The members of one entity, ignores applied — the set the fact geometry uses. */
const memberSet = (entity, ignored) => {
	const view = memberNames(entity, [...ignored]);

	return new Set<string>([...view.properties, ...view.methods]);
};

/** The pair's raw member geometry — what the decision-maker's facts read. */
const geometryOf = (a, b, o) => {
	const ignored = new Set<string>(o.ignoredMembers || []);
	const A = memberSet(a, ignored);
	const B = memberSet(b, ignored);
	const shared = overlaps(A, B);

	return {
		A,
		B,
		rawMetrics: { jaccard: round(shared.jaccard), overlap: round(shared.overlap), sizeDiff: Math.abs(A.size - B.size), inter: shared.inter, union: shared.union },
	};
};

/** The pair's FACT geometry, or null: a subset, or a comparable-size intersection
 *  with at least one shared name whose canonical TYPE agrees (a field cannot be
 *  extracted for two different types). */
const factOf = (a, b, o) => {
	const T = o.tuning.pairsToCompare;
	const ignored = new Set<string>(o.ignoredMembers || []);
	const { A, B, rawMetrics } = geometryOf(a, b, o);
	const contained = (small, big) => small.size > 0 && small.size < big.size && [...small].every((name) => big.has(name));
	if (contained(A, B) && A.size >= T.subsetMinFields) return { a, b, kind: "subset", rawMetrics };
	if (contained(B, A) && B.size >= T.subsetMinFields) return { a, b, kind: "subset", rawMetrics };
	if (rawMetrics.sizeDiff > T.intersectionMaxSizeDiff || rawMetrics.overlap < T.intersectionMinOverlap) return null;
	if (rawMetrics.inter < T.intersectionMinShared) return null;
	const same = typeFacts(memberNames(a, [...ignored]), memberNames(b, [...ignored])).same;

	return same.length > 0 ? { a, b, kind: "intersection", rawMetrics } : null;
};

/**
 * PAIRS TO COMPARE: every pair of entities that shares a sign key, capped. One
 * entity may meet at most `pairsToCompare.maxPerEntity` partners — the ones it
 * shares the MOST keys with — because a popular key (`id`) or a common base
 * would otherwise hand back thousands of pairs.
 */
const pairsToCompare = (entities, rows, o) => {
	const at = new Map<string, number>();
	entities.forEach((entity, i) => at.set(entity.id, i));
	const groups = new Map<string, Set<number>>();
	for (const row of rows) {
		const i = at.get(row.entity);
		if (i === undefined) continue;
		if (!groups.has(row.key)) groups.set(row.key, new Set<number>());
		groups.get(row.key).add(i);
	}
	const shared = new Map<number, Map<number, number>>();
	const valueShared = new Map<number, Map<number, number>>();
	const bump = (i, j, isValue: boolean) => {
		if (!shared.has(i)) shared.set(i, new Map<number, number>());
		shared.get(i).set(j, (shared.get(i).get(j) ?? 0) + 1);
		if (!isValue) return;
		if (!valueShared.has(i)) valueShared.set(i, new Map<number, number>());
		valueShared.get(i).set(j, (valueShared.get(i).get(j) ?? 0) + 1);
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
	const cap = Math.max(1, o.tuning.pairsToCompare.maxPerEntity);
	const kept = new Set<string>();
	for (const [i, partners] of shared) {
		const top = [...partners].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, cap);
		for (const [j] of top) kept.add(i < j ? `${i}::${j}` : `${j}::${i}`);
	}
	const facts = [];
	for (const key of [...kept].map((pair) => pair.split("::").map(Number)).sort((x, y) => x[0] - y[0] || x[1] - y[1])) {
		const [i, j] = key;
		// Two references to one declaration are usage, not a pair to compare.
		if (sameSymbol(entities[i], entities[j])) continue;
		const fact = factOf(entities[i], entities[j], o);
		if (fact) {
			facts.push(fact);
			continue;
		}
		// A joined pair with no extraction FACT is still a pair the matcher must
		// judge: values are the strongest identity, and a store-model copy or an
		// identical shape hides behind mismatched member geometry. The extra kind
		// only says HOW the pair was joined; `decideFacts` ignores both.
		const values = (valueShared.get(i)?.get(j) ?? 0) > 0;
		facts.push({ a: entities[i], b: entities[j], kind: values ? "values" : "pair", rawMetrics: geometryOf(entities[i], entities[j], o).rawMetrics });
	}
	// An alias shares no key with its target (`type X = Y`), yet the decision-maker
	// has a fast path for it: `aliasOf` is looked up directly.
	const seen = new Set(facts.map((fact) => `${fact.a.id}::${fact.b.id}`));
	const byName = byNameIndex(entities);
	for (const entity of entities)
		for (const target of (entity.aliasOf && byName.get(entity.aliasOf)) || [])
			if (!seen.has(`${entity.id}::${target.id}`) && !sameSymbol(entity, target))
				facts.push({ a: entity, b: target, kind: "alias", rawMetrics: { jaccard: 0, overlap: 0, sizeDiff: 0, inter: 0, union: 0 } });

	return facts;
};

export { factOf, geometryOf, pairsToCompare, signRowsOf, valueLeaves };
