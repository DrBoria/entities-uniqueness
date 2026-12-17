"use strict";

// ── SIGNATURE: the entity NAME ─────────────────────────────────────────────
//
// The `signature` category is the entity name, compared twice: the SPELLING
// (`1 − lev / max length` on the lower-cased words joined, so `date_range` and
// `dateRange` are one name) and the WORDS (a word of the larger name that the
// other side also uses is a match).
//
// The method-signature details (`sigKey`, `signatureAgreement`, `shapesAgree`) live
// here too: the report draws one ribbon per parameter position from them.

import { scoreCategory } from "@md-code/utils/evidence/scoring";
import type { Observation, ScoringConfig } from "@md-code/utils/evidence/scoring";
import { normalizedLevenshtein } from "@md-code/utils/text/fuzzy";
import { splitWords } from "@md-code/utils/text";

import { RUBRIC } from "@md-code/entities-uniqueness/config/defaults";
import { CATEGORY, EVIDENCE_STATE, RULE } from "@md-code/entities-uniqueness/constants";
import { observed } from "@md-code/entities-uniqueness/matcher/types";
import type { EntityLike, MethodLike } from "@md-code/entities-uniqueness/matcher/types";
import { paramTypesOf, typesAgree } from "@md-code/entities-uniqueness/matcher/methods";
import type { SignalResult } from "@md-code/entities-uniqueness/matcher/methods";

/** The words a name is compared and displayed by. */
const nameTokens = (name: string): string[] => splitWords(name).map((word) => word.toLowerCase());

/** The spelling a name is compared by: its words, lower-cased and joined. */
const spellingOf = (name: string): string => nameTokens(name).join("");

/** `undefined` and `void` are the same return. */
const returnOf = (method: MethodLike): string => {
	const text = String(method.returnType ?? "").trim();

	return text === "" || text === "undefined" ? "void" : text;
};

/** The shape key of a method: parameter TYPES (not names) plus return type. */
const sigKey = (method: MethodLike): string => `(${paramTypesOf(method).join(",")}):${returnOf(method)}`;

/** One method's parameter positions and its return verdict, as the report draws them. */
const signatureAgreement = (a: MethodLike, b: MethodLike) => {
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

	return { params, returnType: { same: returnOf(a) === returnOf(b) } };
};

/** Do two methods agree on arity, every parameter type and the return type? */
const shapesAgree = (a: MethodLike, b: MethodLike): boolean => {
	if (paramTypesOf(a).length !== paramTypesOf(b).length) return false;
	const agreement = signatureAgreement(a, b);

	return agreement.params.every((position) => position.same) && agreement.returnType.same;
};

/** The words of the larger name — the universe one observation comes from. */
const wordsOf = (left: string[], right: string[]): string[] => [...new Set(right.length > left.length ? right : left)];

/** The two name details: the spelling, and one observation per word. */
const nameObservations = (a: EntityLike, b: EntityLike): Observation[] => {
	const one = nameTokens(String(a.name ?? ""));
	const other = nameTokens(String(b.name ?? ""));
	const left = spellingOf(String(a.name ?? ""));
	const right = spellingOf(String(b.name ?? ""));
	if (left === "" && right === "") return [];
	const out: Observation[] = [];
	const spelling = left === "" || right === "" ? 0 : normalizedLevenshtein(left, right);
	const spellingState = spelling === 1 ? EVIDENCE_STATE.Match : spelling > 0 ? EVIDENCE_STATE.Partial : EVIDENCE_STATE.Mismatch;
	out.push(observed(CATEGORY.Signature, RULE.NameSpelling, spellingState, spelling, "spelling"));
	for (const word of wordsOf(one, other)) {
		const paired = one.includes(word) && other.includes(word);
		out.push(observed(CATEGORY.Signature, RULE.NameToken, paired ? EVIDENCE_STATE.Match : EVIDENCE_STATE.Mismatch, paired ? 1 : 0, word));
	}

	return out;
};

/** The signature category score plus the name halves, as the report paints them. */
const nameScore = (a: EntityLike, b: EntityLike, opts?: { scoring?: ScoringConfig }): SignalResult => {
	const scored = scoreCategory(nameObservations(a, b), CATEGORY.Signature, opts?.scoring ?? RUBRIC);
	const one = spellingOf(String(a.name ?? ""));
	const other = spellingOf(String(b.name ?? ""));
	const aTokens = nameTokens(String(a.name ?? ""));
	const bTokens = nameTokens(String(b.name ?? ""));
	const shared = aTokens.filter((word) => bTokens.includes(word)).length;

	return {
		score: scored.score, n: scored.n,
		hasEvidence: scored.items.length > 0,
		evidence: { observations: scored.n,
			levenshtein: one === "" || other === "" ? 0 : normalizedLevenshtein(one, other),
			tokens: aTokens.length === 0 && bTokens.length === 0 ? 1 : shared / Math.max(aTokens.length, bTokens.length),
			aTokens,
			bTokens,
		},
	};
};

/** `signature`: the name category, the only thing the category holds. */
const score = (a: EntityLike, b: EntityLike, opts?: { scoring?: ScoringConfig }): SignalResult => nameScore(a, b, opts);

export { nameObservations, nameScore, nameTokens, score, shapesAgree, sigKey, signatureAgreement, spellingOf };
