"use strict";

// packages/entities-uniqueness/matcher/methods.ts — methods category only (§5 Ex.3).
//
// What is compared: all members (properties and methods) from both sides.
// From tap.ts: EuRecordForm.members = [{ kind: "property"|"method", name, optional, readonly, type }].
//
// Rules:
//   member: pair by name; same kind + same type + same optional/readonly flags → match (1.0).
//           Any difference → mismatch.
// Unpaired members from either side → mismatch.
// Every observation carries its element's place (§5.0): a match carries BOTH
// sides' member lines, a mismatch the ONE side its member is on.
//
// §5 Ex.3 Pair A: methods 5/5 match x=1.0. Pair B: 4 fields match.

import type { Observation } from "@md-code/utils/evidence/scoring";
import { observed, placeOf } from "@md-code/utils/evidence/scoring";
import type { OriginSpan } from "@md-code/utils/normalize";

const CATEGORY = "methods";

interface Member {
	readonly kind: string;
	readonly name: string;
	readonly optional: boolean;
	readonly readonly: boolean;
	readonly type: string;
	/** The member's own origin (§5.0: the place its observation carries). Absent
	 * when the codec gave none — such a member names no place and stays out of
	 * the observation. */
        readonly origin?: OriginSpan;
}

const matchMethods = (
	leftForms: readonly { readonly members?: readonly Member[] }[],
	rightForms: readonly { readonly members?: readonly Member[] }[]
): readonly Observation[] => {
	const leftMembers = leftForms.flatMap(f => f.members ?? []);
	const rightMembers = rightForms.flatMap(f => f.members ?? []);

	if (leftMembers.length === 0 && rightMembers.length === 0) {
		return [observed(CATEGORY, "member", "notApplicable", 0)];
	}

	const out: Observation[] = [];
	const leftByName = new Map(leftMembers.map(m => [m.name, m]));
	const seenRight = new Set<string>();

	for (const right of rightMembers) {
		if (seenRight.has(right.name)) continue;
		seenRight.add(right.name);

		const left = leftByName.get(right.name);
		if (left === undefined) {
			// The member is on the right only: the mismatch carries its place.
			const aloneRightPlace = placeOf(right.origin);
			if (aloneRightPlace === undefined) continue;
			out.push(observed(CATEGORY, "member", "mismatch", 0, right.name, { b: aloneRightPlace }));
			continue;
		}

		const leftPlace = placeOf(left.origin);
		const rightPlace = placeOf(right.origin);
		const same = left.kind === right.kind && left.type === right.type && left.optional === right.optional && left.readonly === right.readonly;
		// A match carries BOTH sides; a mismatch the side its member is on
		// (§5.0). Either side's place names the element, so one is enough — but a
		// match with neither side would be a placeless match the blob refuses (§3.2
		// rule 3), so such an observation is not written.
		if (leftPlace === undefined && rightPlace === undefined) continue;
		out.push(observed(CATEGORY, "member", same ? "match" : "mismatch", same ? 1 : 0, right.name, {
			a: leftPlace,
			b: rightPlace,
		}));
	}

	for (const left of leftMembers) {
		if (!seenRight.has(left.name)) {
			// The member is on the left only: the mismatch carries its place.
			const leftPlace = placeOf(left.origin);
			if (leftPlace === undefined) continue;
			out.push(observed(CATEGORY, "member", "mismatch", 0, left.name, { a: leftPlace }));
		}
	}

	return out.length === 0 ? [observed(CATEGORY, "member", "notApplicable", 0)] : out;
};

export { matchMethods };
