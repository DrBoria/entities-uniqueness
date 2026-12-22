"use strict";

// packages/entities-uniqueness/filter/owner-part.ts — the owner-part pair filter.
//
// When one record is nested inside the other (`records.parent_record_id` leads
// from the inner to the outer — a function declared inside a function, a style
// block declared inside a component), the two are not a duplicate but part and
// whole (§6 item 11). The core record metadata carries each record's parent; the
// ancestry is the parent chain walked with a visited set, so a defensive cycle
// terminates.

import type { RecordMetaLookup } from "@md-code/eslint-plugin/rule/types";

/** The verdict of the owner-part check on one pair. */
export interface OwnerPartVerdict {
	/** `true` when neither record is a part of the other; the pair proceeds. */
	readonly proceed: boolean;
}

/**
 * Is one record a part of the other? Walks the parent chain of each record and
 * looks for the other record; a record with no reachable parent chain proceeds.
 */
export const test = (
	recordMeta: RecordMetaLookup,
	recordA: number,
	recordB: number,
): OwnerPartVerdict => {
	const metaA = recordMeta(recordA);
	const metaB = recordMeta(recordB);
	if (metaA === null || metaB === null) return { proceed: true };
	const visitedA = new Set<number>([recordA]);
	for (let parent = metaA.parentRecordId; parent !== null; ) {
		if (parent === recordB) return { proceed: false };
		if (visitedA.has(parent)) return { proceed: true };
		visitedA.add(parent);
		const parentMeta = recordMeta(parent);
		if (parentMeta === null) return { proceed: true };
		parent = parentMeta.parentRecordId;
	}
	const visitedB = new Set<number>([recordB]);
	for (let parent = metaB.parentRecordId; parent !== null; ) {
		if (parent === recordA) return { proceed: false };
		if (visitedB.has(parent)) return { proceed: true };
		visitedB.add(parent);
		const parentMeta = recordMeta(parent);
		if (parentMeta === null) return { proceed: true };
		parent = parentMeta.parentRecordId;
	}
	return { proceed: true };
};
