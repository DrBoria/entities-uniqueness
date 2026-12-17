"use strict";

// ── ONE PROPERTY TYPE, AS ONE OBSERVATION ───────────────────────────────────
//
// A shared name is compared by its canonical type text first. When BOTH sides
// declare the property with the SAME foreign declaration, the agreement is a
// usage, not a duplicated declaration: the observation is `notApplicable`, so
// the engine leaves it out of the category score and out of the volume. The
// property's NAME is evidence only when the pair is a copy in something else
// too (see `properties.ts`).

import type { Observation } from "@md-code/utils/evidence/scoring";
import { normalizeTypeString } from "@md-code/utils/similarity/type-similarity";

import { CATEGORY, EVIDENCE_STATE, RULE } from "@md-code/entities-uniqueness/constants";
import { observed } from "@md-code/entities-uniqueness/matcher/types";
import { GENERIC_TYPES } from "@md-code/entities-uniqueness/normalizer/extract";

/** Two names' canonical types agree (`string?` ≡ `string | undefined`). */
const typesAgree = (a: unknown, b: unknown): boolean => normalizeTypeString(a) === normalizeTypeString(b);

/** One paired property type: a shared usage, equality, a placeholder, or a disagreement. */
const typeObservation = (name: string, left: string, right: string, sharedUsage = false): Observation => {
	if (sharedUsage) return observed(CATEGORY.Properties, RULE.PropertyType, EVIDENCE_STATE.NotApplicable, 0, name);
	if (typesAgree(left, right)) return observed(CATEGORY.Properties, RULE.PropertyType, EVIDENCE_STATE.Match, 1, name);
	if (GENERIC_TYPES.has(left) || GENERIC_TYPES.has(right))
		return observed(CATEGORY.Properties, RULE.PropertyType, EVIDENCE_STATE.Partial, 0.3, name);

	return observed(CATEGORY.Properties, RULE.PropertyType, EVIDENCE_STATE.Mismatch, 0, name);
};

export { typeObservation, typesAgree };
