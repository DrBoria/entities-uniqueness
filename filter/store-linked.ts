"use strict";

// packages/entities-uniqueness/filter/store-linked.ts — THE STORE-LINKED FILTER.
//
// A framework store generates an instance type (`Instance<typeof Model>`). That
// type is the store's OWN output: comparing it against the store, or against
// another generated type of the SAME store, is not a hand-written duplicate. A
// hand-written type that copies a store model's shape is NOT dropped — that
// shape is exactly what the properties matchers report (§1.1).
//
// DECISION (documented per the migration note): the old filter read
// `generated`, `storeModel` and `modelName` off the framework-tagged entity —
// data the old normalizer's framework registry (`frameworks/mst.ts`) stamped on
// each entity. The new model carries none of that: the entity codec's shape has
// no framework fields, and the framework-resolver slice has not been wired into
// the tap yet. The fields are therefore declared EXPLICITLY on the form
// (`EuRecordForm.framework / .storeModel / .generated / .modelName` — the tap
// fills them when the resolver slice lands, as named in normalize/tap.ts), and
// this filter decides on them only:
//   - a GENERATED type against a STORE MODEL of the same name;
//   - a STORE MODEL against a GENERATED type of the same name;
//   - two GENERATED types of the SAME model.
// With no framework data present every record is untagged, and the filter
// proceeds — it never refuses on absent data.
//
// A hand-written type whose shape copies a store model's properties never
// matches these conditions (no `generated`/`storeModel` tag), and proceeds to
// the matchers.

import type { EuRecordForm } from "../normalize/tap.js";

/** The verdict of the store-linked check on one pair. */
export interface StoreLinkedVerdict {
	/** `true` when neither record is a store's generated type of the other; the pair proceeds. */
	readonly proceed: boolean;
	/** Why the pair was refused — the data that decided it (null when it proceeds). */
	readonly reason: string | null;
}

/** The small derived fact this filter needs from one record form. */
export interface StoreLinkedFacts {
	readonly generated?: boolean;
	readonly storeModel?: boolean;
	readonly modelName?: string | null;
}

/** The four framework flags this filter reads from Stream 1. */
export const factsOf = (form: EuRecordForm | null): StoreLinkedFacts | null =>
	form === null
		? null
		: {
				generated: form.generated,
				storeModel: form.storeModel,
				modelName: form.modelName,
			};

/**
 * Is one record the generated type of the other's store model, or are both the
 * generated types of one model?
 *
 * Reads the four framework fields the resolver slice fills on the form: a
 * record with `generated === true` is the store's output, a record with
 * `storeModel === true` IS the store model, `modelName` names the model both
 * records belong to. With no tags present the filter proceeds.
 */
export const testFacts = (
	formA: StoreLinkedFacts | null,
	formB: StoreLinkedFacts | null,
): StoreLinkedVerdict => {
	if (formA === null || formB === null) return { proceed: true, reason: null };
	const aIsGenerated = formA.generated === true;
	const bIsGenerated = formB.generated === true;
	if (aIsGenerated && formB.storeModel === true) {
		return { proceed: false, reason: "a is the generated type of store model b" };
	}
	if (bIsGenerated && formA.storeModel === true) {
		return { proceed: false, reason: "b is the generated type of store model a" };
	}
	if (aIsGenerated && bIsGenerated && formA.modelName !== undefined && formA.modelName === formB.modelName) {
		return { proceed: false, reason: "both are generated types of the same store model" };
	}
	return { proceed: true, reason: null };
};

/** Form-level wrapper over `factsOf` + `testFacts` (same predicate). */
export const test = (
	formA: EuRecordForm | null,
	formB: EuRecordForm | null,
): StoreLinkedVerdict => testFacts(factsOf(formA), factsOf(formB));
