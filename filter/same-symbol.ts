"use strict";

// packages/entities-uniqueness/filter/same-symbol.ts — THE SAME-SYMBOL FILTER (§5, §2.3 step 3).
//
// Two entities that RESOLVE to the SAME declaration are two references to one type,
// not two duplicates: a base clause (`extends` / `implements`), a re-export and an
// explicitly named import all collapse to the one declaration they name. The refusal
// is declared IDENTITY OF DECLARATION, never equal names: two files that each declare
// `interface Props` are two declarations in the index — an ordinary duplicate case —
// and proceed. Equal names and kinds NEVER refuse a pair; only edges that resolve the
// two records to one and the same declaration do.
//
// WHAT THE GRAPH CARRIES (no invented field — the model as it stands):
//   - table 9 `edges` (`EdgeCsrView`), one edge per relation, no namespace (§4.3). A
//     node of the view is a FILE id (§2.1: nodes are the unique file ids of
//     `src_file_id` / `dst_file_id`; `edge-walk.ts`: "A node of `EdgeCsrView` is a FILE
//     id"). The forward walk of a file node gives the edges that FILE carries — an edge
//     row keeps its `src_record_id`, but the CSR walk is per file (`ForwardEdge` has no
//     source record) — and each edge carries a `dst` node plus an interned `target`
//     (§1.3: `<canonical key>#<symbol>`, a `node_modules/<pkg>/<sub>` or a `global#<name>`);
//   - `recordMeta`: { fileId, fileKey, parentRecordId } of every record;
//   - the stream-1 form (`EuRecordForm`): the record's own name.
//
// THE MODEL GAP, named for the next slice (do not paper over it):
//   a bare alias `type X = Y` emits NO edge — the entity codec's `heritageRelationsOf`
//   (`packages/utils/normalize/ast/entity.ts`) counts `declare` only for `extends` /
//   `implements`, and a type alias has no heritage clause. Nor does a module import or a
//   heritage base today name the DECLARATION it points at: `import { X } from "./b"`
//   resolves to the module file and its target carries no `#symbol` half, and a base
//   written as a bare name (`extends Base`) resolves to a `node_modules/Base` target
//   with a NULL `dst_file_id`. This filter therefore refuses ONLY what the graph
//   proves — a declaration edge (`declare` / `import` / `typeImport`) whose interned
//   target spells the other record's `<file>#<name>`, or two records whose declaration
//   edges resolve to ONE and the same NAMED declaration — and proceeds (fail-open) on
//   everything else. A bare-alias pair cannot be refused until the slice that writes
//   symbol-carrying edges lands. A shared plain module import is the USAGES filter's
//   evidence, never this filter's: two duplicates may import the same module, and
//   refusing on that would kill them (§5).

import type { EdgeCsrView } from "@md-code/utils/csr";
import { edgesFrom } from "@md-code/utils/csr/edge-walk";
import { relationCodeOfName } from "@md-code/eslint-plugin/rule/relation-codes";
import type { RecordMetaLookup } from "@md-code/eslint-plugin/rule/types";

import type { EuRecordForm } from "../normalize/tap.js";

/** The verdict of the same-symbol check on one pair. */
export interface SameSymbolVerdict {
	/** `true` when the two records are two declarations, not one; the pair proceeds. */
	readonly proceed: boolean;
	/**
	 * The declaration the refused pair resolves to — the §1.3 interned target
	 * (`<file>#<symbol>`, `node_modules/…`, `global#…`); `null` on a fail-open verdict.
	 */
	readonly declaration: string | null;
}

/**
 * The relations that point a piece at a DECLARATION (§4.3): `declare` (a base
 * clause), `import` / `typeImport` (a borrowed declaration). A plain `call` / `read`
 * / `mutate` / `assign` edge does not say two records are one declaration, so it is
 * not evidence here.
 */
const DECLARATION_KINDS: readonly number[] = [
	relationCodeOfName("declare"),
	relationCodeOfName("import"),
	relationCodeOfName("typeImport"),
];

/**
 * Do the two records point at ONE declaration?
 *
 * Reads the shared `edges` view, the record metadata and the two stream-1 forms for
 * their names. Refusal conditions — declaration identity, never name equality:
 *   - one record's file carries a declaration edge whose interned target spells the
 *     OTHER record's declaration, `<the other fileKey>#<the other name>` (§1.3): one
 *     record's declaration IS the other's (a base, a re-export, a named import);
 *   - the two records' declaration edges resolve to ONE and the same NAMED
 *     declaration — a `<file>#<symbol>` target in common. A symbol-less target is a
 *     module, not a declaration: two records may share a module import and still be
 *     duplicates, so a shared module proves nothing here.
 *
 * Equal names and kinds are never a refusal — they are the ordinary duplicate case.
 * Any datum missing — metadata, form, edges — the pair proceeds: no resolution is
 * invented (fail-open).
 */
/** The small derived fact this filter needs from one record form. */
export interface SameSymbolFacts {
	readonly name: string;
}

/** The record's own name — the only field this filter reads from Stream 1. */
export const factsOf = (form: EuRecordForm | null): SameSymbolFacts | null =>
	form === null ? null : { name: form.name };

/**
 * Do the two records point at ONE declaration? The fact-based predicate: the
 * plugin reads each record once and keeps only `factsOf(form)` (never the form).
 */
export const testFacts = (
	recordMeta: RecordMetaLookup,
	recordA: number,
	recordB: number,
	edges: EdgeCsrView,
	factsA: SameSymbolFacts | null,
	factsB: SameSymbolFacts | null,
): SameSymbolVerdict => {
	const metaA = recordMeta(recordA);
	const metaB = recordMeta(recordB);
	// No metadata for a record: its file is unknown — nothing resolves.
	if (metaA === null || metaB === null) return { proceed: true, declaration: null };
	// A record with no stream-1 form carries no name of its own, and the name spells the
	// declaration an edge must point at — without it the pair proceeds, no guess.
	if (factsA === null || factsB === null) return { proceed: true, declaration: null };

	// One record's declaration edge names the OTHER record's declaration: the first is
	// the second (base, re-export, named import) — one entity, refused.
	const aToB = namesDeclaration(edges, metaA.fileId, metaB.fileKey, factsB.name);
	if (aToB !== null) return { proceed: false, declaration: aToB };
	const bToA = namesDeclaration(edges, metaB.fileId, metaA.fileKey, factsA.name);
	if (bToA !== null) return { proceed: false, declaration: bToA };

	// Both records resolve through the same NAMED declaration. Only between two
	// different files: the walk is per file, and one file's edges are shared with itself.
	if (metaA.fileId !== metaB.fileId) {
		const shared = sharedNamedDeclaration(edges, metaA.fileId, metaB.fileId);
		if (shared !== null) return { proceed: false, declaration: shared };
	}

	// Reaching here with equal names is NOT a refusal: two records that merely share a
	// name and kind are two declarations, and the pair proceeds to the matchers.
	return { proceed: true, declaration: null };
};

/** Form-level wrapper over `factsOf` + `testFacts` (same predicate). */
export const test = (
	recordMeta: RecordMetaLookup,
	recordA: number,
	recordB: number,
	edges: EdgeCsrView,
	formA: EuRecordForm | null,
	formB: EuRecordForm | null,
): SameSymbolVerdict =>
	testFacts(recordMeta, recordA, recordB, edges, factsOf(formA), factsOf(formB));

/**
 * Does the file `srcFileId` carry a declaration edge that NAMES the declaration
 * `fileKey` + `name` (§1.3's `<canonical key>#<symbol>`)?
 *
 * The target must spell the other record's file together with its name: a target
 * without the symbol half (today's module imports and heritage bases carry none)
 * names no declaration and is not evidence here.
 */
const namesDeclaration = (
	edges: EdgeCsrView,
	srcFileId: number,
	fileKey: string,
	name: string,
): string | null => {
	const spelled = `${fileKey}#${name}`;
	for (const edge of edgesFrom(edges, srcFileId)) {
		if (!DECLARATION_KINDS.includes(edge.edgeKind)) continue;
		if (edge.target === spelled) return edge.target;
	}

	return null;
};

/**
 * The NAMED declaration (`<file>#<symbol>`) both files carry a declaration edge to,
 * or `null` when they share none.
 */
const sharedNamedDeclaration = (edges: EdgeCsrView, fileIdA: number, fileIdB: number): string | null => {
	const fromA = namedDeclarationTargets(edges, fileIdA);
	for (const fromB of namedDeclarationTargets(edges, fileIdB)) {
		if (fromA.has(fromB)) return fromB;
	}

	return null;
};

/** Is the target a project declaration (`<canonical key>#<symbol>`), not a module or a global? */
const isNamedDeclarationTarget = (target: string): boolean =>
	target.includes("#") && !target.startsWith("global#") && !target.startsWith("node_modules/");

/** The distinct NAMED declaration targets of a file node's declaration edges. */
const namedDeclarationTargets = (edges: EdgeCsrView, fileId: number): ReadonlySet<string> => {
	const out = new Set<string>();
	for (const edge of edgesFrom(edges, fileId)) {
		if (!DECLARATION_KINDS.includes(edge.edgeKind)) continue;
		// A named declaration is spelled `<path>#<symbol>` (§1.3); a package target
		// (`node_modules/…`) or a global one (`global#…`) names a module or an object,
		// not a project declaration — two records may share it without being one.
		if (isNamedDeclarationTarget(edge.target)) out.add(edge.target);
	}

	return out;
};