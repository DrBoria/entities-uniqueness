"use strict";

// SIGNATURE: the entity NAME, and for the members both sides share — by exact
// name or by a near-miss rename — whether their canonical types agree.
//
// Two facts, one file, because a name IS part of a signature: the engine keeps
// `name` as its own always-on signal, while `signature` grades the members.
// Parameter NAMES are local labels, not shape: `f(id: string)` and
// `f(ticketId: string)` are the same signature. Only canonical TYPES are
// compared, and only after the normalizer has made them canonical.

import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { splitWords } from "@md-code/utils/text";
import { normalizedLevenshtein, tokenOverlap } from "@md-code/utils/text/fuzzy";
import { memberNames, pairMembers, typesAgree } from "./methods";

type Member = { name?: string; type?: string };
type Method = { name?: string; params?: unknown[]; paramTypes?: unknown[]; returnType?: string };
type Signable = { name?: string; properties?: Member[]; methods?: Method[] };

const round = (n: number): number => Math.round(n * 1000) / 1000;

const paramTypesOf = (method: Method): readonly unknown[] => method.paramTypes ?? method.params ?? [];

/** The words a name is compared and displayed by. */
const nameTokens = (name: string): string[] => splitWords(name).map((word) => word.toLowerCase());

/** The shape key of a method: parameter TYPES (not names) plus return type. */
const sigKey = (method: Method): string => `(${paramTypesOf(method).join(",")}):${method.returnType || "void"}`;

/**
 * The per-position facts the score is built from: one entry per parameter
 * POSITION (present on each side? do the types agree?) plus the return verdict.
 * `shapesAgree` is this AND; the report draws the same facts.
 */
const signatureFacts = (a: Method, b: Method) => {
	const left = paramTypesOf(a);
	const right = paramTypesOf(b);
	const params = [];
	for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
		const one = index < left.length ? left[index] : null;
		const other = index < right.length ? right[index] : null;
		params.push({
			index,
			left: one,
			right: other,
			leftPresent: one !== null,
			rightPresent: other !== null,
			same: one !== null && other !== null && typesAgree(one, other),
		});
	}
	return { params, returnType: { same: typesAgree(a.returnType || "void", b.returnType || "void") } };
};

/** Do two methods agree on parameter types (position-wise) and return type? */
const shapesAgree = (a: Method, b: Method): boolean => {
	if (paramTypesOf(a).length !== paramTypesOf(b).length) return false;
	const facts = signatureFacts(a, b);
	return facts.params.every((fact) => fact.same) && facts.returnType.same;
};

/** `name`: how alike the two entity names are — letters and words, blended. */
const nameScore = (a: Signable, b: Signable, opts?) => {
	const o = opts ?? {};
	const T = { ...DEFAULTS.tuning.name, ...((o.tuning || {}).name || {}) };
	const left = String(a.name || "");
	const right = String(b.name || "");
	if (!left.length && !right.length)
		return { score: 0, hasEvidence: false, evidence: { levenshtein: 0, tokens: 0, aTokens: [], bTokens: [] } };
	const spelling = (name) => nameTokens(name).join("");
	const letters = normalizedLevenshtein(spelling(left), spelling(right));
	const words = tokenOverlap(left, right);
	const total = T.levenshteinWeight + T.tokenWeight;
	const evidence = { levenshtein: round(letters), tokens: round(words), aTokens: nameTokens(left), bTokens: nameTokens(right) };
	return {
		score: total === 0 ? letters : (T.levenshteinWeight * letters + T.tokenWeight * words) / total,
		hasEvidence: true,
		evidence,
	};
};

/**
 * `signature`: of the METHODS the two entities share — exact or a graded
 * near-miss rename — how many also agree on parameter and return types. The
 * signature is a method signature; a shared property NAME is not one (that is
 * the `properties` signal), so a pair of method-less shapes has no signature.
 */
const score = (a: Signable, b: Signable, opts?) => {
	const o = opts ?? {};
	const T = { ...DEFAULTS.tuning.signature, ...((o.tuning || {}).signature || {}) };
	const left = memberNames(a, o.ignoredMembers);
	const right = memberNames(b, o.ignoredMembers);
	let shared = 0;
	let matching = 0;
	const ours = new Map((a.methods ?? []).map((method) => [method.name, method]));
	const theirs = new Map((b.methods ?? []).map((method) => [method.name, method]));
	for (const pair of pairMembers(left.methods, right.methods, T.nearMissFloor)) {
		shared += 1;
		const one = ours.get(pair.left);
		const other = theirs.get(pair.right);
		if (one && other && shapesAgree(one, other)) matching += 1;
	}
	// Nothing shared, or nothing that agrees: the signal has no signature to
	// report (a 0 would just dilute the other signals that did fire).
	if (shared === 0 || matching === 0)
		return { score: 0, hasEvidence: false, evidence: { shared, matching, methods: shared } };
	let value = matching / shared;
	// One shared method makes the ratio binary, so the pair that happens to share
	// a single `dispose()` would read as a perfect signature: discount it.
	if (shared === 1 && value > 0) value *= 1 - T.singleMethodDiscount;
	return { score: value, hasEvidence: true, evidence: { shared, matching, methods: shared, singleShared: shared === 1 } };
};

export { nameScore, nameTokens, score, shapesAgree, sigKey, signatureFacts };
