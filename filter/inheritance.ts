"use strict";

// packages/entities-uniqueness/filter/inheritance.ts — THE INHERITANCE FILTER (§5 example 3).
//
// Two entity records that share the same ancestor (`extends Error`, `implements
// ApiErrorShape`) are already related — but ONLY when the relation is direct: one
// declares the other as its base. The document's §5 worked example (Pair A, records
// 301/302): `ApiErrorShape extends Error` and `PaymentGatewayError extends Error` —
// both declare `Error` as ancestor, so the pair passes. If `PaymentGatewayError`
// ALSO implements `ApiErrorShape` (`implements ApiErrorShape`), that creates a
// `declare` edge (302 → 301) and the pair is cut before matcher — it is no longer
// two independent entities, one IS an extension of the other.
//
// This filter reads EdgeCSR for `declare` relations with target-ancestor: does 301
// or 302 declare the other as its base? When yes, the pair is refused — they are not
// duplicates, they are inheritance.

import type { EdgeCsrView } from "@md-code/utils/csr";
import { edgesFrom } from "@md-code/utils/csr/edge-walk";
import type { RecordMetaLookup } from "@md-code/eslint-plugin/rule/types";
import { relationCodeOfName } from "@md-code/eslint-plugin/rule/relation-codes";

/** The verdict of the inheritance check on one pair. */
export interface InheritanceVerdict {
        /** `true` when neither record declares the other; the pair proceeds to matcher. */
        readonly proceed: boolean;
        /** Which record declares which (if any) — the ancestor chain evidence. */
        readonly declares: readonly { readonly from: number; readonly to: number }[];
}

/** The relation code of `declare` (§4.3). */
const DECLARE_CODE = relationCodeOfName("declare");

/**
 * Does one record declare the other as its ancestor?
 *
 * Reads the shared `edges` view. The `declare` relation with target-ancestor (§5):
 * an edge from record 301 → 302 means 301 declares 302 as its base. When such an
 * edge exists, the pair is refused — they are not duplicates, they are inheritance.
 *
 * `recordFileIds` maps each record to its file; an edge to an outside-repository
 * target (`dst_file_id = null`) joins no node, so it is matched by `target` string only
 * (§1.3).
 */
export const test = (
	recordMeta: RecordMetaLookup,
	recordA: number,
	recordB: number,
	edges: EdgeCsrView,
): InheritanceVerdict => {
	const metaA = recordMeta(recordA);
	const metaB = recordMeta(recordB);
	if (metaA === null || metaB === null) {
		return { proceed: true, declares: [] };
	}
	// Does A declare B, or B declare A? (§5: one IS an extension of the other.)
	const aDeclaresB = hasTarget(edges, metaA.fileId, metaB.fileId);
	const bDeclaresA = hasTarget(edges, metaB.fileId, metaA.fileId);
	if (!aDeclaresB && !bDeclaresA) {
		return { proceed: true, declares: [] };
	}
	const result: { from: number; to: number }[] = [];
	if (aDeclaresB) result.push({ from: recordA, to: recordB });
	if (bDeclaresA) result.push({ from: recordB, to: recordA });
	return { proceed: false, declares: result };
};

/**
 * Does the file of `srcRecord` declare the file of `dstRecord` as its ancestor?
 *
 * Walks the forward edges of `srcRecord`'s file node, looking for a `declare` edge
 * whose target file is `dstRecord`'s file.
 */
const hasTarget = (
        edges: EdgeCsrView,
        srcFileId: number,
        dstFileId: number,
): boolean => {
        const outgoing = edgesFrom(edges, srcFileId);
        return outgoing.some((edge) => edge.edgeKind === DECLARE_CODE && edge.dstNodeId === dstFileId);
};