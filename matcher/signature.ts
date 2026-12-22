"use strict";

// packages/entities-uniqueness/matcher/signature.ts — signature category (§5 Ex.3).
//
// What the category compares (§5, Example 3, the signature row): the TYPES of
// the members, the RETURN of the methods, and the NAME. Three observations from
// the three things the signature of an entity is made of:
//
//   signature.name         — the declared name, by its spelling: the words of
//                             both names lower-cased and joined, then the share
//                             NOT an edit (`1 − lev / max length`, from
//                             `@md-code/utils/text`) — so `date_range` and
//                             `dateRange` are one name. One observation.
//   signature.memberType   — one observation per member pair (paired by name):
//                             the member's type written on both sides. Members
//                             with the SAME type carry the same correlation key
//                             (`type:<type>`), so the engine's decay group
//                             counts the repeated agreement once — that is the
//                             damping of §5 ("4 types, 2× string → damping"):
//                             the four strings are one habit, not four pieces.
//   signature.returnType   — one observation per METHOD member pair: the method's
//                             return type (`ret:<type>` key). Properties have no
//                             return; the category simply does not ask.
//
// §5 Ex.3 Pair A (interface vs class): 4 member types (2× string damped), the
// return, the name — 6 observations, n/k 6/6, raw 0.9 with the name at 0.40.
// A pair with neither a name nor a member carries no signature at all:
// notApplicable.

import type { Observation } from "@md-code/utils/evidence/scoring";
import { observed, placeOf } from "@md-code/utils/evidence/scoring";
import type { OriginSpan } from "@md-code/utils/normalize";
import { normalizedLevenshtein, splitWords } from "@md-code/utils/text";

const CATEGORY = "signature";

interface Member {
	readonly kind: string;
	readonly name: string;
	readonly optional: boolean;
	readonly readonly: boolean;
	readonly type: string;
	/** The member's own origin (§5.0: the place its type observation carries). */
	readonly origin?: OriginSpan;
}

/** The words a name is compared and displayed by, lower-cased: one spelling. */
const nameTokens = (name: string): readonly string[] =>
	splitWords(name).map((word) => word.toLowerCase());

/** The spelling a name is compared by: its words, lower-cased and joined. */
const spellingOf = (name: string): string => nameTokens(name).join("");

const matchSignature = (
	leftForms: readonly { readonly name?: string; readonly members?: readonly Member[]; readonly origin?: OriginSpan }[],
	rightForms: readonly { readonly name?: string; readonly members?: readonly Member[]; readonly origin?: OriginSpan }[]
): readonly Observation[] => {
	const leftName = leftForms[0]?.name ?? "";
	const rightName = rightForms[0]?.name ?? "";
	const leftMembers = leftForms.flatMap((form) => form.members ?? []);
	const rightMembers = rightForms.flatMap((form) => form.members ?? []);

	if (spellingOf(leftName) === "" && spellingOf(rightName) === "" && leftMembers.length === 0 && rightMembers.length === 0) {
		return [observed(CATEGORY, "signature", "notApplicable", 0)];
	}

	const out: Observation[] = [];

	// The name: one observation, the share of the longer spelling that is not an
	// edit. An empty spelling on one side is no agreement at all. The place of a
	// name is where the entity declaration was written (§5.0: the place the name
	// observation carries) — the codec's own origin on the form.
	const leftSpelling = spellingOf(leftName);
	const rightSpelling = spellingOf(rightName);
	if (leftSpelling !== "" && rightSpelling !== "") {
		const x = normalizedLevenshtein(leftSpelling, rightSpelling);
		const state = x === 0 ? "mismatch" : "match";
		const leftNamePlace = placeOf(leftForms[0]?.origin);
		const rightNamePlace = placeOf(rightForms[0]?.origin);
		const nameKey = leftName === rightName ? leftName : `${leftName}~${rightName}`;
		out.push(observed(CATEGORY, "name", state, x, nameKey, {
			a: leftNamePlace,
			b: rightNamePlace,
		}));
	}

	// The members, paired by name: the type each side writes for the member.
	const leftByName = new Map(leftMembers.map((member) => [member.name, member]));
	const seenRight = new Set<string>();
	for (const right of rightMembers) {
		if (seenRight.has(right.name)) continue;
		seenRight.add(right.name);

		const left = leftByName.get(right.name);
		if (left === undefined) continue;

		const sameType = left.type === right.type;
		const leftPlace = placeOf(left.origin);
		const rightPlace = placeOf(right.origin);
		// A match must carry BOTH sides (§3.2 rule 3); with no place on either
		// side there is no element to name, so the observation is not written.
		if (leftPlace === undefined && rightPlace === undefined) continue;
		out.push(
			observed(
				CATEGORY,
				"memberType",
				sameType ? "match" : "mismatch",
				sameType ? 1 : 0,
				sameType ? left.type : `${left.type}~${right.type}`,
				{ a: leftPlace, b: rightPlace },
			),
		);

		// The return of a method member: the pair, not the property.
		if (left.kind === "method" || right.kind === "method") {
			const sameReturn = left.type === right.type;
			out.push(
				observed(
					CATEGORY,
					"returnType",
					sameReturn ? "match" : "mismatch",
					sameReturn ? 1 : 0,
					sameReturn ? left.type : `${left.type}~${right.type}`,
					{ a: leftPlace, b: rightPlace },
				),
			);
		}
	}

	return out.length === 0 ? [observed(CATEGORY, "signature", "notApplicable", 0)] : out;
};

export { matchSignature };
