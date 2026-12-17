"use strict";

// ── METHODS: the behaviour vocabulary ──────────────────────────────────────
//
// Methods are paired by exact name, then by the near-miss spelling
// (`fetchTicket` ↔ `fetchTirket`) with the similarity as the graded `x`. For
// every paired method the arity, each parameter position and the return type are
// compared; a position only one side declares is a mismatch, and `undefined` is
// the same return as `void`.
//
// The member view, the ignore list and the name pairing live in `./properties`;
// this file re-exports them so a consumer of the behaviour half reads one path.

import type { Observation, ScoringConfig } from "@md-code/utils/evidence/scoring";

import { RUBRIC } from "@md-code/entities-uniqueness/config/defaults";
import { CATEGORY, EVIDENCE_STATE, RULE } from "@md-code/entities-uniqueness/constants";
import { observed } from "@md-code/entities-uniqueness/matcher/types";
import type { EntityLike, MethodLike } from "@md-code/entities-uniqueness/matcher/types";
import {
	categoryScoreOf,
	ignoredOf,
	memberNames,
	overlaps,
	pairMembers,
	typeAgreement,
	typesAgree,
	universeOf,
} from "@md-code/entities-uniqueness/matcher/properties";
import type { MemberPair, MemberView, SignalResult } from "@md-code/entities-uniqueness/matcher/properties";

const paramTypesOf = (method: MethodLike): readonly unknown[] => method.paramTypes ?? method.params ?? [];

/** `undefined` and `void` are the same "nothing returned". */
const returnTextOf = (method: MethodLike): string => {
	const text = String(method.returnType ?? "").trim();

	return text === "" || text === "undefined" ? "void" : text;
};

/** One method name: exact, a graded near miss, or nothing in common. */
const nameObservation = (name: string, pair: MemberPair | undefined): Observation => {
	if (!pair) return observed(CATEGORY.Methods, RULE.MethodName, EVIDENCE_STATE.Mismatch, 0, name);
	if (pair.exact) return observed(CATEGORY.Methods, RULE.MethodName, EVIDENCE_STATE.Match, 1, name);

	return observed(CATEGORY.Methods, RULE.MethodName, EVIDENCE_STATE.Partial, pair.similarity, name);
};

/** Parameter positions: a position only one side declares is a mismatch. */
const paramObservations = (name: string, left: MethodLike, right: MethodLike): Observation[] => {
	const one = paramTypesOf(left);
	const other = paramTypesOf(right);
	const out: Observation[] = [];
	for (let index = 0; index < Math.max(one.length, other.length); index += 1) {
		const same = index < one.length && index < other.length && typesAgree(one[index], other[index]);
		out.push(observed(CATEGORY.Methods, RULE.ParamType, same ? EVIDENCE_STATE.Match : EVIDENCE_STATE.Mismatch, same ? 1 : 0, `${name}#${index}`));
	}

	return out;
};

/** Every behaviour fact of a pair: names, arity, parameter types and returns. */
const methodObservations = (a: EntityLike, b: EntityLike, ignoredMembers?: readonly string[]): Observation[] => {
	const left = memberNames(a, ignoredMembers);
	const right = memberNames(b, ignoredMembers);
	if (left.methods.size === 0 && right.methods.size === 0) return [];
	const pairs = pairMembers(left.methods, right.methods);
	const byLeft = new Map(pairs.map((pair) => [pair.left, pair]));
	const byRight = new Map(pairs.map((pair) => [pair.right, pair]));
	const ours = new Map((a.methods ?? []).map((method) => [String(method.name ?? ""), method]));
	const theirs = new Map((b.methods ?? []).map((method) => [String(method.name ?? ""), method]));
	const out: Observation[] = [];
	for (const name of universeOf(left.methods, right.methods)) {
		const pair = byLeft.get(name) ?? byRight.get(name);
		out.push(nameObservation(name, pair));
		if (!pair) continue;
		const one = ours.get(pair.left);
		const other = theirs.get(pair.right);
		if (!one || !other) continue;
		const sameCount = paramTypesOf(one).length === paramTypesOf(other).length;
		out.push(
			observed(CATEGORY.Methods, RULE.ParamCount, sameCount ? EVIDENCE_STATE.Match : EVIDENCE_STATE.Mismatch, sameCount ? 1 : 0, pair.left),
		);
		out.push(...paramObservations(pair.left, one, other));
		const sameReturn = returnTextOf(one) === returnTextOf(other);
		out.push(
			observed(CATEGORY.Methods, RULE.ReturnType, sameReturn ? EVIDENCE_STATE.Match : EVIDENCE_STATE.Mismatch, sameReturn ? 1 : 0, pair.left),
		);
	}

	return out;
};

/** `methods`: the behaviour category, as the report paints it. */
const score = (a: EntityLike, b: EntityLike, opts?: { ignoredMembers?: readonly string[]; scoring?: ScoringConfig }): SignalResult => {
	const left = memberNames(a, opts?.ignoredMembers);
	const right = memberNames(b, opts?.ignoredMembers);
	const shared = overlaps(left.methods, right.methods);
	const nearMiss = pairMembers(left.methods, right.methods).filter((pair) => !pair.exact).length;
	const result = categoryScoreOf(methodObservations(a, b, opts?.ignoredMembers), CATEGORY.Methods, opts?.scoring ?? RUBRIC);

	return {
		...result,
		evidence: {
			jaccard: Math.round(shared.jaccard * 1000) / 1000,
			overlap: Math.round(shared.overlap * 1000) / 1000,
			aCount: left.methods.size,
			bCount: right.methods.size,
			...(nearMiss === 0 ? {} : { nearMiss }),
		},
	};
};

export {
	ignoredOf,
	memberNames,
	methodObservations,
	overlaps,
	pairMembers,
	paramTypesOf,
	score,
	typeAgreement,
	typesAgree,
	type MemberPair,
	type MemberView,
	type SignalResult,
};
export { propertyObservations, shapeScore } from "@md-code/entities-uniqueness/matcher/properties";
