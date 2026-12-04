"use strict";

// VALUES: do the two entities stand for the same VALUES?
//
// A closed SET of literals (`enum {P="p"}` ≡ `type X = "p"`) or a deep TREE of
// initializers (`const A = {...}` vs `const B = {...}`). Key order is irrelevant,
// array order is not, function bodies are never compared — only their presence.
// In a tree only REAL leaves (primitives) are observations: a ref holds nothing,
// so a ref-only pair never reads as an identical copy. Entities with neither
// (a bare interface) carry no evidence and the decision-maker redistributes it.

import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { effectiveMass, type Observation } from "@md-code/utils/evidence";
import { atLeast } from "@md-code/utils/math";

/** What `walk` accumulates: matched values, nodes visited, the values seen. */
type Mass = { matched: number; total: number; observations: Observation[] };
const round = (n: number): number => Math.round(n * 1000) / 1000;

/** A ref that could not be resolved carries NO value evidence. */
const isUnresolved = (node): boolean => node != null && typeof node === "object" && node.kind === "unresolved";
/** A REAL leaf: compared by its own value (a primitive, or a legacy opaque text). */
const isRealLeaf = (node): boolean =>
	node != null && typeof node === "object" && (node.kind === "primitive" || node.kind === "opaque");
const hasRealValueLeaf = (node): boolean => {
	if (node == null || typeof node !== "object") return false;
	if (isRealLeaf(node)) return true;
	if (node.kind === "array") return (node.items || []).some(hasRealValueLeaf);
	if (node.kind === "object") return Object.values(node.entries || {}).some(hasRealValueLeaf);
	return false;
};

/** A closed set: different sizes share the smaller one; grading, not identity. */
const setScore = (A: readonly unknown[], B: readonly unknown[]) => {
	const right = new Set(B);
	const shared = A.filter((value) => right.has(value)).length;
	const identical = A.length === B.length && shared === A.length;
	return { score: identical ? 1 : shared / Math.max(A.length, B.length, 1), identical, shared };
};

// `total` counts the node plus the larger of the two sides' descendants.
const walk = (a, b, acc: Mass, path = ""): boolean => {
	// An unresolved reference has no value to compare: neutral, never evidence.
	if (isUnresolved(a) || isUnresolved(b)) return true;
	acc.total += 1;
	if (a == null || b == null) return false;
	if (a.kind !== b.kind) return false;
	if (a.kind === "primitive" || a.kind === "opaque") {
		const same = a.kind === "primitive" ? a.value === b.value : a.text === b.text;
		if (!same) return false;
		acc.matched += 1;
		acc.observations.push({ position: acc.observations.length, form: path || "value" });
		return true;
	}
	if (a.kind === "function") {
		acc.matched += 1;
		return true;
	}
	if (a.kind === "array") {
		const items = a.items || [];
		const other = b.items || [];
		let all = items.length === other.length;
		for (let at = 0; at < Math.max(items.length, other.length); at += 1)
			if (!walk(items[at] ?? null, other[at] ?? null, acc, `${path}[${at}]`)) all = false;
		if (all) acc.matched += 1;
		return all;
	}
	if (a.kind === "object") {
		const entries = a.entries || {};
		const other = b.entries || {};
		const keys = Object.keys(entries);
		const otherKeys = Object.keys(other);
		const has = (bag, key: string): boolean => Object.prototype.hasOwnProperty.call(bag, key);
		const sharedKeys = keys.filter((key) => has(other, key));
		// Key NAMES are identity, not value: a renamed copy changes every key and
		// keeps every value, so equal arity with (almost) no shared name compares
		// the i-th value to the i-th value — only if both sides carry a real leaf.
		const renamed =
			keys.length === otherKeys.length &&
			keys.length > 0 &&
			sharedKeys.length * 2 < keys.length &&
			hasRealValueLeaf(a) &&
			hasRealValueLeaf(b);
		let all = keys.length === otherKeys.length;
		if (renamed) {
			for (let at = 0; at < keys.length; at += 1)
				if (!walk(entries[keys[at]], other[otherKeys[at]], acc, `${path}.${keys[at]}`)) all = false;
		} else {
			for (const key of new Set([...keys, ...otherKeys]))
				if (!walk(has(entries, key) ? entries[key] : null, has(other, key) ? other[key] : null, acc, `${path}.${key}`))
					all = false;
		}
		if (all) acc.matched += 1;
		return all;
	}
	return false;
};

/** Nodes of a tree: all of them (the denominator floor) or only those carrying
 *  a comparable VALUE — a bare container is shape, a function is never by value. */
const countNodes = (node, valuesOnly = false): number => {
	if (node == null || typeof node !== "object" || isUnresolved(node)) return 0;
	if (valuesOnly && node.kind === "function") return 0;
	const children = node.kind === "array" ? node.items || [] : node.kind === "object" ? Object.values(node.entries || {}) : [];
	if (!children.length) return node.kind === "array" || node.kind === "object" ? 1 - Number(valuesOnly) : 1;
	const self = node.kind === "array" || node.kind === "object" ? 1 - Number(valuesOnly) : 1;
	return self + children.reduce((sum: number, item) => sum + countNodes(item, valuesOnly), 0);
};

const treeScore = (a, b) => {
	const acc: Mass = { matched: 0, total: 0, observations: [] };
	const rawIdentical = walk(a, b, acc);
	const total = Math.max(acc.total, countNodes(a), countNodes(b), 1);
	// The evidence-mass law: an identical tree needs `minTreeNodes` independent
	// matched VALUES (a leaf per distinct path).
	const mass = effectiveMass(acc.observations, DEFAULTS.tuning.values.runDecay);
	const identical = rawIdentical && atLeast(mass, DEFAULTS.tuning.values.minTreeNodes);
	return { score: identical ? 1 : round(acc.matched / total), identical, matched: acc.matched, total, mass };
};

/** `values`: the closed set when both sides have one, else the deep trees. */
const score = (a, b, opts?) => {
	const T = { ...DEFAULTS.tuning.values, ...(((opts ?? {}).tuning || {}).values || {}) };
	const setA = a.values ?? [];
	const setB = b.values ?? [];
	const treeA = a.valueTree ?? null;
	const treeB = b.valueTree ?? null;
	if (setA.length && setB.length) {
		const closed = setScore(setA, setB);
		const total = Math.max(setA.length, setB.length);
		return {
			score: closed.score,
			hasEvidence: true,
			evidence: { form: "set", identical: closed.identical, aCount: setA.length, bCount: setB.length, matched: closed.shared, total },
		};
	}
	if (treeA != null && treeB != null) {
		const tree = treeScore(treeA, treeB);
		if (Math.max(countNodes(treeA, true), countNodes(treeB, true)) < T.minTreeNodes)
			return { score: 0, hasEvidence: false, evidence: { form: "tree", identical: false, matched: 0, total: tree.total } };
		return {
			score: tree.score,
			hasEvidence: true,
			evidence: { form: "tree", identical: tree.identical, matched: tree.matched, total: tree.total, mass: tree.mass },
		};
	}
	return { score: 0, hasEvidence: false, evidence: { form: null, identical: false, matched: 0, total: 0 } };
};

export { countNodes, score, setScore, treeScore };
