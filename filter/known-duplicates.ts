"use strict";

// C39: PAIRS OF FILES WHOSE DUPLICATION IS KNOWN BY CONSTRUCTION.
//
// `knownDuplicates: [[globA, globB], ...]` names two file sets that are allowed to mirror each other (two
// IDE adapters, a twin file per platform). Only the two sides of a listed pair excuse each other; a file
// inside one side is still compared against everything outside it.

import { isMatch } from "@md-code/entities-uniqueness/config/paths";

const matchesPattern = (rel: string, pattern: string): boolean => typeof pattern === "string" && pattern.length > 0 && isMatch(rel, pattern);

export const isKnownDuplicate = (fileA: string, fileB: string, knownDuplicates: readonly (readonly string[])[] | undefined): boolean => {
	if (!Array.isArray(knownDuplicates)) return false;

	return knownDuplicates.some(
		(pair) =>
			Array.isArray(pair) &&
			pair.length === 2 &&
			((matchesPattern(fileA, pair[0]) && matchesPattern(fileB, pair[1])) || (matchesPattern(fileA, pair[1]) && matchesPattern(fileB, pair[0]))),
	);
};

export { matchesPattern };
