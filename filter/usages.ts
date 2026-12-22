"use strict";

// packages/entities-uniqueness/filter/usages.ts — THE USAGES FILTER (§4.3, §5).
//
// The relation vocabulary is the language's, one for every product (§4.3): the
// filter names the relations it reads once, through the core's `relationCodeOfName`,
// and decodes a found edge with the core's `relationKindOf` — there is no local
// list of edge names and no second reverse mapping.
//
// An entity that one file imports or type-imports is in a composition/dependency
// relationship with the other entity: they are not two duplicates, one uses the
// other. §5 step 2: `CartModel` imports `Money` — the pair is noise, not a duplicate.
//
// The evidence lives in the SHARED edge graph (§2.1, `edges`): `import` and
// `typeImport` edges between the two records' files. The filter reads the file ids
// of both records through `recordMeta` and walks both directions of the edges — the
// pair is refused when one record's file USES the other's file, and the evidence is
// which relations were found.

import type { EdgeCsrView } from "@md-code/utils/csr";
import { edgesFrom } from "@md-code/utils/csr/edge-walk";
import type { RecordMetaLookup } from "@md-code/eslint-plugin/rule/types";
import { relationCodeOfName, relationKindOf } from "@md-code/eslint-plugin/rule/relation-codes";

/** The verdict of the usages check on one pair. */
export interface UsagesVerdict {
	/** `true` when neither file uses the other; the pair proceeds to matching. */
	readonly proceed: boolean;
	/** One relation per found edge: which record's file uses which relation. */
	readonly usages: readonly { readonly from: number; readonly kind: string }[];
}

/** The relation code of `import` (§4.3). */
export const IMPORT_CODE = relationCodeOfName("import");
/** The relation code of `typeImport` (§4.3). */
export const TYPE_IMPORT_CODE = relationCodeOfName("typeImport");

/**
 * Does one record's file import or type-import the other's file?
 *
 * Reads the shared `edges` view in BOTH directions (the forward walk of each
 * record's file node): an edge whose `dstNodeId` is the other file is a usage — its
 * `edgeKind` names the relation (§4.3).
 */
export const test = (
	recordMeta: RecordMetaLookup,
	recordA: number,
	recordB: number,
	edges: EdgeCsrView,
): UsagesVerdict => {
	const metaA = recordMeta(recordA);
	const metaB = recordMeta(recordB);
	if (metaA === null || metaB === null) return { proceed: true, usages: [] };
	const aToB = usesFrom(edges, metaA.fileId, metaB.fileId);
	const bToA = usesFrom(edges, metaB.fileId, metaA.fileId);
	if (aToB.length === 0 && bToA.length === 0) return { proceed: true, usages: [] };
	const usages: { from: number; kind: string }[] = [];
	for (const kind of aToB) usages.push({ from: recordA, kind });
	for (const kind of bToA) usages.push({ from: recordB, kind });
	return { proceed: false, usages };
};

/**
 * The relation names of the usage edges from the file `srcFileId` to the file
 * `dstFileId`. A usage is an edge whose `edgeKind` is one of the filter's relations;
 * the edge is decoded through the core's `relationKindOf` so the verdict names the
 * relation the way §4.3 does, never as a raw code.
 */
const usesFrom = (edges: EdgeCsrView, srcFileId: number, dstFileId: number): readonly string[] =>
	edgesFrom(edges, srcFileId)
		.filter((edge) => isUsageKind(edge.edgeKind) && edge.dstNodeId === dstFileId)
		.map((edge) => relationKindOf(edge.edgeKind));

/** Is this edge one of the usage relations of §4.3? */
const isUsageKind = (edgeKind: number): boolean =>
	edgeKind === IMPORT_CODE || edgeKind === TYPE_IMPORT_CODE;
