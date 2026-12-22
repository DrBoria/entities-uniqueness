"use strict";

// packages/entities-uniqueness/matcher/values.ts — the values category (§6 item 12).
//
// What is compared: the runtime literal values of object-literal (and enum)
// members. A member read through a name without a literal is `unavailable`; an
// entity with no runtime values (an interface or a type alias) is
// `notApplicable`. Equal literals are a `match` with x = 1; two numbers are
// compared by `1 − |a − b| / max(a, b)`; differing strings/booleans are a
// `mismatch`. Every observation carries the member's place (§5.0); a matched
// member exists on both sides, so a match and a value mismatch both carry both
// sides — `unavailable`/`notApplicable` carry none (no element).

import type { Observation } from "@md-code/utils/evidence/scoring";
import { observed, placeOf } from "@md-code/utils/evidence/scoring";
import type { OriginSpan } from "@md-code/utils/normalize";

const CATEGORY = "values";

interface Member {
	readonly kind: string;
	readonly name: string;
	readonly value?: string | number | boolean | null;
	/** The member's own origin (§5.0: the place its observation carries). */
	readonly origin?: OriginSpan;
}

interface Form {
	readonly entityKind?: string;
	readonly members?: readonly Member[];
}

/** The rule a member value's observation is named by: enum members vs object members. */
const ruleOf = (form: Form): string => (form.entityKind === "enum" ? "setMember" : "leaf");

/** The printed name of a literal value: strings keep their quotes. */
const valueNameOf = (value: string | number | boolean | null): string =>
	typeof value === "string" ? JSON.stringify(value) : String(value);

/** The closeness of two literal values: 1 equal, numeric closeness for numbers. */
const valueCloseness = (
	left: string | number | boolean | null,
	right: string | number | boolean | null,
): { readonly equal: boolean; readonly x: number } => {
	if (left === right) return { equal: true, x: 1 };
	if (typeof left === "number" && typeof right === "number") {
		const max = Math.max(Math.abs(left), Math.abs(right));
		if (max === 0) return { equal: true, x: 1 };
		const x = 1 - Math.abs(left - right) / max;
		return { equal: x === 1, x };
	}
	return { equal: false, x: 0 };
};

const matchValues = (
	leftForms: readonly Form[],
	rightForms: readonly Form[],
): readonly Observation[] => {
	const left = leftForms[0];
	const right = rightForms[0];
	if (left === undefined || right === undefined) return [observed(CATEGORY, "leaf", "notApplicable", 0)];
	const runtimeKind = (form: Form): boolean => form.entityKind === "object" || form.entityKind === "enum";
	if (!runtimeKind(left) || !runtimeKind(right)) return [observed(CATEGORY, "leaf", "notApplicable", 0)];

	const rule = ruleOf(left);
	const leftMembers = left.members ?? [];
	const rightMembers = right.members ?? [];
	const rightByName = new Map(rightMembers.map((member) => [member.name, member]));
	const out: Observation[] = [];

	for (const member of leftMembers) {
		if (member.kind !== "property") continue;
		const other = rightByName.get(member.name);
		if (other === undefined) continue;
		const leftPlace = placeOf(member.origin);
		const rightPlace = placeOf(other.origin);
		if (member.value === undefined || other.value === undefined) {
			out.push(observed(CATEGORY, rule, "unavailable", 0, member.name));
			continue;
		}
		const leftValue = valueNameOf(member.value);
		const rightValue = valueNameOf(other.value);
		const key = leftValue === rightValue ? leftValue : `${leftValue}~${rightValue}`;
		const closeness = valueCloseness(member.value, other.value);
		if (closeness.equal) out.push(observed(CATEGORY, rule, "match", 1, key, { a: leftPlace, b: rightPlace }));
		else if (closeness.x > 0) out.push(observed(CATEGORY, rule, "match", closeness.x, key, { a: leftPlace, b: rightPlace }));
		else out.push(observed(CATEGORY, rule, "mismatch", 0, key, { a: leftPlace, b: rightPlace }));
	}

	return out.length === 0 ? [observed(CATEGORY, rule, "notApplicable", 0)] : out;
};

export { matchValues };
