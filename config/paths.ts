"use strict";

// The glob matcher the rule uses for its own patterns (`knownDuplicates`).
//
// Which files are read is NOT decided here: the index is exactly what ESLint
// lints (`index/workflow.ts` asks `indexFiles`), and everything else the rule
// needs comes from its options (`context.options`).

import { minimatch } from "minimatch";

// A pattern is a glob, a `/regexp/` literal or a `^…$` regexp. A bad pattern is
// not a reason to fail a lint: it matches nothing.
const compileMatcher = (pattern) => {
	if (pattern instanceof RegExp) return (p) => pattern.test(p);
	if (typeof pattern !== "string" || pattern.length === 0) return null;
	if (pattern.startsWith("/") && pattern.endsWith("/") && pattern.length > 2) {
		try {
			const re = new RegExp(pattern.slice(1, -1));

			return (p) => re.test(p);
		} catch {
			return null;
		}
	}
	if (pattern.startsWith("^") && pattern.endsWith("$")) {
		try {
			const re = new RegExp(pattern);

			return (p) => re.test(p);
		} catch {
			return null;
		}
	}

	return (p) => minimatch(p, pattern);
};

// The full relative path, or the bare name — so `*.test.ts` matches anywhere.
const matchesPath = (m, relPath) => {
	if (m(relPath)) return true;
	const base = relPath.slice(relPath.lastIndexOf("/") + 1);

	return base !== relPath && m(base);
};

// A path hit by a pattern — the question `knownDuplicates` pairs ask.
const isMatch = (relPath, pattern) => {
	const m = compileMatcher(pattern);

	return m ? matchesPath(m, relPath) : false;
};

/** Whether a root-relative path sits in one of the configured canon folders. */
const inFolder = (relPath: string, folders: readonly string[]): boolean =>
	folders.some((folder) => relPath === folder || relPath.startsWith(`${folder}/`));

export { compileMatcher, inFolder, isMatch, matchesPath };
