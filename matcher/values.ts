"use strict";

// ── VALUES: the literal an entity stands for ───────────────────────────────
//
// Two forms, one rule each. A closed SET (an enum, a string/number union) is
// compared member by member: a member both sides list is a match. A deep TREE
// (an object literal, a store) is compared leaf by leaf at the same PATH: the
// same typed primitive in the same place is a match, a different one is a
// mismatch, and a reference the checker could not resolve is `unavailable` — it
// carries no value, so it must not count against the pair either.
//
// A `function` marker is compared as a marker: two functions at the same path
// are one value, a function against anything else is not.

import { mass, scoreCategory } from "@md-code/utils/evidence/scoring";
import type { Observation, ScoringConfig } from "@md-code/utils/evidence/scoring";

import { RUBRIC } from "@md-code/entities-uniqueness/config/defaults";
import { CATEGORY, EVIDENCE_STATE, RULE } from "@md-code/entities-uniqueness/constants";
import { observed } from "@md-code/entities-uniqueness/matcher/types";
import type { EntityLike, ValueNode } from "@md-code/entities-uniqueness/matcher/types";
import type { SignalResult } from "@md-code/entities-uniqueness/matcher/methods";

/** One leaf of a value tree, by its path. */
type Leaf = { path: string; kind: "primitive" | "function" | "unresolved"; token: string };

const tokenOf = (node: ValueNode): string =>
	node.kind === "opaque"
		? `o:${String(node.text ?? "")}`
		: node.value === null
			? "null"
			: `${typeof node.value}:${String(node.value)}`;

/** Every leaf of a tree, in document order, addressed by its path. */
const leavesOf = (node: ValueNode | null | undefined, path = "", out: Leaf[] = []): Leaf[] => {
	if (!node || typeof node !== "object") return out;
	const at = path === "" ? "value" : path;
	if (node.kind === "unresolved") {
		out.push({ path: at, kind: "unresolved", token: "" });

		return out;
	}
	if (node.kind === "function") {
		out.push({ path: at, kind: "function", token: "function" });

		return out;
	}
	if (node.kind === "primitive" || node.kind === "opaque") {
		out.push({ path: at, kind: "primitive", token: tokenOf(node) });

		return out;
	}
	if (node.kind === "array") (node.items ?? []).forEach((item, index) => leavesOf(item, `${at}[${index}]`, out));
	if (node.kind === "object") for (const [key, item] of Object.entries(node.entries ?? {})) leavesOf(item, `${at}.${key}`, out);

	return out;
};

/** The set member as one comparable token. */
const setToken = (value: unknown): string => JSON.stringify(value ?? null);

/** The paths of the larger side, `left` first when both have the same count. */
const pathsOf = (left: Leaf[], right: Leaf[]): string[] => {
	const one = left.map((leaf) => leaf.path);
	const other = right.map((leaf) => leaf.path);

	return other.length > one.length ? [...other, ...one.filter((path) => !other.includes(path))] : [...one, ...other.filter((path) => !one.includes(path))];
};

/** One tree leaf: a missing side, an unresolved reference, or a real comparison. */
const leafObservation = (path: string, one: Leaf | undefined, other: Leaf | undefined): Observation => {
	if (one?.kind === "unresolved" || other?.kind === "unresolved")
		return observed(CATEGORY.Values, RULE.Leaf, EVIDENCE_STATE.Unavailable, 0, path);
	if (!one || !other) return observed(CATEGORY.Values, RULE.Leaf, EVIDENCE_STATE.Mismatch, 0, path);
	const bothFunctions = one.kind === "function" && other.kind === "function";
	const same = bothFunctions || (one.kind === "primitive" && other.kind === "primitive" && one.token === other.token);

	return observed(CATEGORY.Values, RULE.Leaf, same ? EVIDENCE_STATE.Match : EVIDENCE_STATE.Mismatch, same ? 1 : 0, path);
};

/** Every value fact of a pair: the closed set, or the leaf tree. */
const valueObservations = (a: EntityLike, b: EntityLike): Observation[] => {
	const setA = (a.values ?? []).map(setToken);
	const setB = (b.values ?? []).map(setToken);
	if (setA.length > 0 && setB.length > 0) {
		const left = new Set(setA);
		const right = new Set(setB);
		const universe =
			setB.length > setA.length
				? [...right, ...[...left].filter((entry) => !right.has(entry))]
				: [...left, ...[...right].filter((entry) => !left.has(entry))];
		const out: Observation[] = [];
		for (const token of universe) {
			const paired = left.has(token) && right.has(token);
			out.push(
				observed(CATEGORY.Values, RULE.SetMember, paired ? EVIDENCE_STATE.Match : EVIDENCE_STATE.Mismatch, paired ? 1 : 0, token),
			);
		}

		return out;
	}
	const treeA = leavesOf(a.valueTree);
	const treeB = leavesOf(b.valueTree);
	if (treeA.length === 0 && treeB.length === 0) return [];
	const ours = new Map(treeA.map((leaf) => [leaf.path, leaf]));
	const theirs = new Map(treeB.map((leaf) => [leaf.path, leaf]));

	return pathsOf(treeA, treeB).map((path) => leafObservation(path, ours.get(path), theirs.get(path)));
};

/** `values`: the literal category, as the report paints it. */
const score = (a: EntityLike, b: EntityLike, opts?: { scoring?: ScoringConfig }): SignalResult => {
	const observations = valueObservations(a, b);
	const scored = scoreCategory(observations, CATEGORY.Values, opts?.scoring ?? RUBRIC);
	const matched = observations.filter((observation) => observation.state === EVIDENCE_STATE.Match).length;
	const volume = mass(opts?.scoring ?? RUBRIC, observations).value;

	return {
		score: scored.score, n: scored.n,
		hasEvidence: scored.items.length > 0,
		evidence: { observations: scored.n,
			form: (a.values ?? []).length > 0 && (b.values ?? []).length > 0 ? "set" : (a.valueTree ?? b.valueTree) ? "tree" : null,
			identical: scored.score === 1 && observations.length > 0,
			aCount: a.values?.length ?? leavesOf(a.valueTree).length,
			bCount: b.values?.length ?? leavesOf(b.valueTree).length,
			matched,
			total: observations.length,
			mass: volume,
		},
	};
};

export { leafObservation, leavesOf, score, valueObservations };
