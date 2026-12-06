"use strict";

// ── THE VERDICT ─────────────────────────────────────────────────────────────
//
// This file owns NO arithmetic. The five matchers say WHAT was compared (an
// `Observation[]`), the generic engine (`@md-code/utils/evidence/scoring`) turns
// that list into similarity, volume, confidence and one verdict. What lives here
// is the domain's reading of the answer: the kind of finding and the one sentence
// a reader sees.
//
// There are no tiers of our own, no gates, no vetoes and no fast paths: a pair is
// a finding exactly when the engine says the score reached the configured cut.
// The KIND is geometry — equal property sets are a `duplicate`, anything else is
// a `duplicatedPart` — and never a second score.

import { decide as decideEvidence } from "@md-code/utils/evidence/scoring";
import type { CategoryScore, Decision, ScoringConfig } from "@md-code/utils/evidence/scoring";

import { DEFAULT_THRESHOLDS, DEFAULT_WEIGHTS } from "@md-code/entities-uniqueness/config/defaults";
import { EXCLUDED_USAGE, KIND, SIGNAL_ORDER, TIER } from "@md-code/entities-uniqueness/constants";
import { sameSymbol } from "@md-code/entities-uniqueness/filter/same-symbol";
import { matchSignals } from "@md-code/entities-uniqueness/matcher/index";
import type { MatchContext } from "@md-code/entities-uniqueness/matcher/index";
import { memberNames, typeFacts } from "@md-code/entities-uniqueness/matcher/methods";
import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";

/** What the engine answered, plus the domain's reading of it. */
interface Verdict extends Decision {
	readonly signals: Readonly<Record<string, CategoryScore>>;
	readonly weights: Readonly<Record<string, number>>;
	readonly thresholds: Readonly<{ error: number; warn: number }>;
	readonly contributions: Readonly<Record<string, number>>;
	readonly evidencing: readonly string[];
	readonly kind: string;
	readonly tier: string | null;
	readonly isError: boolean;
	readonly vetoes: readonly string[];
	readonly reason: string;
	/** The shared imported types this verdict was compared WITHOUT, as readable names. */
	readonly excluded: readonly string[];
}

/** One decided pair. */
interface Match {
	readonly a: EntityLike;
	readonly b: EntityLike;
	readonly decision: Verdict;
	readonly tier: string | null;
	readonly kind: string;
	readonly reason: string;
}

/** What a pair needs to be scored: the engine's config and the matchers' context. */
type CompareOptions = MatchContext & { readonly scoring: ScoringConfig };

const tick = (value: number): string => value.toFixed(2);

/** The per-category numbers of the sentence, in the report's own order. */
const categoryText = (verdict: Verdict): string =>
	SIGNAL_ORDER.map((key) => {
		const category = verdict.signals[key];
		const score = category && Number.isFinite(category.score) ? category.score : 0;

		return `${key} ${tick(score)}`;
	}).join(", ");

/** The one sentence a finding carries, everywhere. */
const sentenceOf = (a: EntityLike, b: EntityLike, verdict: Verdict): string => {
	const part = verdict.kind === KIND.DuplicatedPart ? "a part of " : "";
	const base = `\`${a.name ?? ""}\` repeats ${part}\`${b.name ?? ""}\` — score ${tick(verdict.score)} (${categoryText(verdict)})`;

	return verdict.excluded.length === 0 ? base : `${base}${EXCLUDED_USAGE.Sentence}${verdict.excluded.join(", ")}`;
};

/** The property names of one side, the ignore list applied. */
const namesOf = (entity: EntityLike, ignoredMembers?: readonly string[]): ReadonlySet<string> =>
	memberNames(entity, ignoredMembers).properties;

/** Every member of `small` is also in `big`. */
const contains = (big: ReadonlySet<string>, small: ReadonlySet<string>): boolean =>
	small.size > 0 && [...small].every((name) => big.has(name));

/**
 * WHAT the pair is, from geometry alone: `duplicate` when the property-name sets
 * are equal, or one contains the other with every shared property of the same
 * type; `duplicatedPart` when the shape only partly corresponds, or when the
 * values on both sides are comparable and disagree.
 */
const kindOf = (a: EntityLike, b: EntityLike, valuesDiffer: boolean, ignoredMembers?: readonly string[]): string => {
	if (valuesDiffer) return KIND.DuplicatedPart;
	const A = namesOf(a, ignoredMembers);
	const B = namesOf(b, ignoredMembers);
	if (A.size === B.size && A.size > 0 && contains(A, B)) return KIND.Duplicate;
	const left = memberNames(a, ignoredMembers);
	const right = memberNames(b, ignoredMembers);
	const typesAgree = typeFacts(left, right).differ.length === 0;

	return typesAgree && (contains(A, B) || contains(B, A)) ? KIND.Duplicate : KIND.DuplicatedPart;
};

/** ONE pair put to the engine; the answer IS the verdict. */
const verdictOf = (a: EntityLike, b: EntityLike, options: CompareOptions): Verdict => {
	const signals = matchSignals(a, b, options);
	const answer = decideEvidence(options.scoring, signals.observations);
	const byCategory = Object.fromEntries(answer.categories.map((category) => [category.id, category]));
	const weights = Object.fromEntries(Object.keys(options.scoring.categories).map((id) => [id, options.scoring.categories[id].weight]));
	const contributions = Object.fromEntries(
		answer.categories.map((category) => [category.id, category.weight * category.score]),
	);
	const kind = kindOf(a, b, signals.valuesDiffer, options.ignoredMembers);
	const tier = answer.match ? TIER.Error : null;
	const verdict: Verdict = {
		...answer,
		signals: byCategory,
		weights,
		thresholds: { error: options.scoring.threshold, warn: options.scoring.threshold },
		contributions,
		evidencing: answer.categories.filter((category) => category.items.length > 0).map((category) => category.id),
		kind,
		tier,
		isError: answer.match,
		vetoes: [],
		reason: "",
		excluded: signals.excludedUsage,
	};

	return { ...verdict, reason: sentenceOf(a, b, verdict) };
};

/** One pair decided: null when it is the same declaration twice or below the cut. */
const matchPair = (a: EntityLike, b: EntityLike, options: CompareOptions): Match | null => {
	if (sameSymbol(a, b)) return null;
	const decision = verdictOf(a, b, options);
	if (!decision.match) return null;

	return { a, b, decision, tier: decision.tier, kind: decision.kind, reason: decision.reason };
};

/** The same pair reached through several keys keeps the strongest verdict. */
const dedupPairs = <T extends { a: EntityLike; b: EntityLike; decision: { score: number } }>(matches: readonly T[]): T[] => {
	const best = new Map<string, T>();
	for (const match of matches) {
		const key = [match.a.id, match.b.id].sort().join("::");
		const seen = best.get(key);
		if (!seen || match.decision.score > seen.decision.score) best.set(key, match);
	}

	return [...best.values()];
};

export { DEFAULT_THRESHOLDS, DEFAULT_WEIGHTS, dedupPairs, kindOf, matchPair, sentenceOf, verdictOf };
export type { CompareOptions, Match, Verdict };
