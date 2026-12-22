"use strict";

// packages/entities-uniqueness/matcher/inheritance.ts — inheritance category only (§5 Ex.3).
//
// What is compared: the ancestors (extends/implements) from both sides.
// If both write the same ancestor (e.g., `extends Error`) → match (1.0).
// If one writes an ancestor and the other doesn't → mismatch.
// Neither writes any ancestors → notApplicable.
//
// From tap.ts: EuRecordForm has `extends` (string[]) and `implements` (string[]).
// Every observation carries its element's place (§5.0): a match carries BOTH
// sides' entity lines, a mismatch the ONE side the ancestor clause is on.

import type { Observation } from "@md-code/utils/evidence/scoring";
import { observed, placeOf } from "@md-code/utils/evidence/scoring";
import type { OriginSpan } from "@md-code/utils/normalize";

const CATEGORY = "inheritance";

/** The comparison result for this category. */
const matchInheritance = (
	leftForms: readonly { readonly extends: readonly string[]; readonly implements: readonly string[]; readonly origin?: OriginSpan }[],
	rightForms: readonly { readonly extends: readonly string[]; readonly implements: readonly string[]; readonly origin?: OriginSpan }[]
): readonly Observation[] => {
	const leftAncestors = new Set([...leftForms.flatMap(f => f.extends), ...leftForms.flatMap(f => f.implements)]);
	const rightAncestors = new Set([...rightForms.flatMap(f => f.extends), ...rightForms.flatMap(f => f.implements)]);

	// No ancestors on either side? Not applicable.
	if (leftAncestors.size === 0 && rightAncestors.size === 0) {
		return [observed(CATEGORY, "ancestor", "notApplicable", 0)];
	}

	const out: Observation[] = [];
	const seen = new Set<string>();
	// The place of an ancestor is where the entity declaration was written (the
	// heritage clause is on the declaration itself, §5.0).
	const leftPlace = placeOf(leftForms[0]?.origin);
	const rightPlace = placeOf(rightForms[0]?.origin);
	for (const [ancestor] of leftAncestors.entries()) {
		if (seen.has(ancestor)) continue;
		seen.add(ancestor);

		if (rightAncestors.has(ancestor)) {
			// A match must carry BOTH sides (§3.2 rule 3); with no entity line on
			// either side there is no element to name, so the observation is dropped.
			if (leftPlace === undefined || rightPlace === undefined) continue;
			out.push(observed(CATEGORY, "ancestor", "match", 1, ancestor, { a: leftPlace, b: rightPlace }));
		} else {
			// The ancestor is on the left only: the mismatch carries its entity's place.
			if (leftPlace === undefined) continue;
			out.push(observed(CATEGORY, "ancestor", "mismatch", 0, ancestor, { a: leftPlace }));
		}
	}
	for (const [ancestor] of rightAncestors.entries()) {
		if (seen.has(ancestor)) continue;
		// The ancestor is on the right only: the mismatch carries its entity's place.
		if (rightPlace === undefined) continue;
		out.push(observed(CATEGORY, "ancestor", "mismatch", 0, ancestor, { b: rightPlace }));
	}

	return out.length === 0 ? [observed(CATEGORY, "ancestor", "notApplicable", 0)] : out;
};

export { matchInheritance };
