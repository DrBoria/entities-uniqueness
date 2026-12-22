"use strict";

// packages/entities-uniqueness/filter/known-duplicates.ts — THE KNOWN-DUPLICATES
// FILTER (§5, the config-known-duplicates row).
//
// The config's `knownDuplicates` is a list of path GLOBS: a glob names the set of
// files whose entity duplication is known by construction (two adapters of the
// same model shape, a generated twin kept in sync). Two files on DIFFERENT entries
// of the list declare their entities a known pair and the pair is excused; two
// records on the SAME entry are not excused — the list declares the pairing of
// two sets, not a self-pairing.
//
// The matcher is the shared glob function of `@md-code/utils` (segment glob:
// `*` any run inside a segment, `?` one character, `**` zero or more segments);
// the path is compared by its FULL canonical key or by its basename.

import { pathGlobMatches } from "@md-code/utils/normalize/glob-match";
import type { RecordMetaLookup } from "@md-code/eslint-plugin/rule/types";

/** The verdict of the known-duplicates check on one pair. */
export interface KnownDuplicatesVerdict {
	/** `true` when the pair is NOT declared; the pair proceeds to matching. */
	readonly proceed: boolean;
}

/** Which entry of the list a file key matched; `null` when it matched none. */
const entryIndexOf = (fileKey: string, knownDuplicates: readonly string[]): number => {
	for (let index = 0; index < knownDuplicates.length; index += 1) {
		if (pathGlobMatches(knownDuplicates[index] as string, fileKey)) return index;
	}

	return null;
};

/**
 * Is this pair declared in the config as a known duplicate?
 *
 * A pair is refused when one record's file key matches one entry of the list and
 * the other record's file key matches a DIFFERENT entry. Both on one entry, or
 * either unmatched, the pair proceeds.
 */
export const test = (
	recordMeta: RecordMetaLookup,
	recordA: number,
	recordB: number,
	knownDuplicates: readonly string[],
): KnownDuplicatesVerdict => {
	if (knownDuplicates.length === 0) return { proceed: true };
	const metaA = recordMeta(recordA);
	const metaB = recordMeta(recordB);
	if (metaA === null || metaB === null) return { proceed: true };
	const indexA = entryIndexOf(metaA.fileKey, knownDuplicates);
	const indexB = entryIndexOf(metaB.fileKey, knownDuplicates);
	if (indexA === null || indexB === null) return { proceed: true };
	// A and B sit on DIFFERENT entries: the list declares the pairing of the two
	// sets, the pair is already decided and never reaches scoring. The SAME entry
	// (or no entry at all) is not a declaration: the pair proceeds.
	return { proceed: indexA === indexB };
};
