"use strict";

// ── THE FIVE GROUPS, AS ONE LIST OF OBSERVATIONS ───────────────────────────
//
// Each matcher says WHAT was compared; this module concatenates the five lists
// and hands them to the generic engine. Nothing here scores, ranks or prunes: a
// pair is compared in full, and `decide()` alone says whether it is a match.
//
// The order is the report's order (properties, methods, signature, values,
// inheritance) so the engine's decay groups and the printed sentence agree.

import type { Observation, ScoringConfig } from "@md-code/utils/evidence/scoring";

import { CATEGORY, EVIDENCE_STATE } from "@md-code/entities-uniqueness/constants";
import { inheritanceObservations } from "@md-code/entities-uniqueness/matcher/inheritance";
import type { HeritageContext } from "@md-code/entities-uniqueness/matcher/inheritance";
import { memberNames, methodObservations, propertyObservations } from "@md-code/entities-uniqueness/matcher/methods";
import { nameObservations } from "@md-code/entities-uniqueness/matcher/signature";
import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";
import { excludedTypeNames } from "@md-code/entities-uniqueness/matcher/usage";
import { valueObservations } from "@md-code/entities-uniqueness/matcher/values";

/** What a pair needs to be compared: the corpus' heritage, the ignore list and the scoring config. */
export interface MatchContext {
	readonly heritage?: HeritageContext | null;
	readonly ignoredMembers?: readonly string[];
	readonly scoring?: ScoringConfig;
}

/** Every observation of one pair, group by group. */
const observationsOf = (a: EntityLike, b: EntityLike, context: MatchContext = {}): Observation[] => {
	const rest = [
		...methodObservations(a, b, context.ignoredMembers),
		...nameObservations(a, b),
		...valueObservations(a, b),
		...inheritanceObservations(a, b, context.heritage ?? null),
	];
	// A shared imported type is a usage, not a copy — unless the pair is a copy in
	// something else: then the declared-twice name is evidence, as the shape is.
	// "Something else" is behaviour: methods, values, inheritance. The entity's own
	// NAME (the signature category) is not — two class names that merely look alike
	// say nothing about the shape declared under them.
	const copiedElsewhere = rest.some(
		(observation) =>
			observation.category !== CATEGORY.Signature &&
			(observation.state === EVIDENCE_STATE.Match || observation.state === EVIDENCE_STATE.Partial),
	);

	return [...propertyObservations(a, b, context.ignoredMembers, copiedElsewhere), ...rest];
};

/** The observations of one category, for the kind's own reading of the shape. */
const inCategory = (observations: readonly Observation[], category: string): Observation[] =>
	observations.filter((observation) => observation.category === category);

/** What the pairing is handed: the whole list, or nothing when it is empty. */
interface Signals {
	readonly observations: Observation[];
	readonly valuesDiffer: boolean;
	/** The shared imported types the pair was compared WITHOUT, as readable names. */
	readonly excludedUsage: readonly string[];
}

/** One pair the filter let through, with everything the matchers said about it. */
export interface MatchedPair {
	readonly a: EntityLike;
	readonly b: EntityLike;
	readonly signals: Signals;
}

/** THE MATCH STEP: one decision-grade signal list per kept pair. Nothing here rejects a pair. */
const matchPairs = (pairs: readonly { readonly a: EntityLike; readonly b: EntityLike }[], context: MatchContext = {}): MatchedPair[] =>
	pairs.map((pair) => ({ a: pair.a, b: pair.b, signals: matchSignals(pair.a, pair.b, context) }));

/** The production path: every group, unconditionally. */
const matchSignals = (a: EntityLike, b: EntityLike, context: MatchContext = {}): Signals => {
	const observations = observationsOf(a, b, context);
	const valuesDiffer = inCategory(observations, CATEGORY.Values).some(
		(observation) => observation.state === "mismatch" || observation.state === "partial",
	);

	return { observations, valuesDiffer, excludedUsage: excludedTypeNames(memberNames(a, context.ignoredMembers), memberNames(b, context.ignoredMembers)) };
};

export { inCategory, matchPairs, matchSignals, observationsOf };
export type { Signals };
