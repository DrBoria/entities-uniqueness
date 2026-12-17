"use strict";

// PATH VOCABULARY: the folders a run compares against, and the glob matcher the
// rule uses for its own patterns (`knownDuplicates`).
//
// Which files are read is NOT decided here: the files a run covers are ESLint's
// answer (the controller asks it), and the canon folders a rule names are the
// product's own settings.

import { minimatch } from "minimatch";
import { inFolder } from "@md-code/utils/fs";
import { rootRelativeFolders } from "@md-code/eslint-plugin/config";

/** A folder as the rule wants it: posix, no `./`, no trailing slash. An absolute folder is made root-relative. */
const folderForm = (root: string, folder: string): string => rootRelativeFolders([folder], root)[0] ?? "";

/** The configured folders, each in the one root-relative form the shared Value Object answers. */
const normalizeFolders = (folders: unknown, root: string): string[] => rootRelativeFolders(folders, root);

/** Whether a root-relative path sits in one of the configured folders (a segment edge, never a prefix). */
const insideFolder = (relPath: string, folder: string): boolean => inFolder(relPath, folder.replace(/\/+$/, ""));

/** Whether a root-relative path sits in any of the configured folders. */
const inAnyFolder = (relPath: string, folders: readonly string[]): boolean => folders.some((folder) => insideFolder(relPath, folder));

// A pattern is a glob, a `/regexp/` literal or a `^…$` regexp. A bad pattern is
// not a reason to fail a lint: it matches nothing.
const compileMatcher = (pattern: string | RegExp): ((value: string) => boolean) | null => {
	if (pattern instanceof RegExp) return (value) => pattern.test(value);
	if (typeof pattern !== "string" || pattern.length === 0) return null;
	if (pattern.startsWith("/") && pattern.endsWith("/") && pattern.length > 2) {
		try {
			const re = new RegExp(pattern.slice(1, -1));

			return (value) => re.test(value);
		} catch {
			return null;
		}
	}
	if (pattern.startsWith("^") && pattern.endsWith("$")) {
		try {
			const re = new RegExp(pattern);

			return (value) => re.test(value);
		} catch {
			return null;
		}
	}

	return (value) => minimatch(value, pattern);
};

// The full relative path, or the bare name — so `*.test.ts` matches anywhere.
const matchesPath = (matcher: (value: string) => boolean, relPath: string): boolean => {
	if (matcher(relPath)) return true;
	const base = relPath.slice(relPath.lastIndexOf("/") + 1);

	return base !== relPath && matcher(base);
};

/** A pattern hit by a pattern — the question `knownDuplicates` pairs ask. */
const isMatch = (relPath: string, pattern: string): boolean => {
	const matcher = compileMatcher(pattern);

	return matcher ? matchesPath(matcher, relPath) : false;
};

export {
	compileMatcher,
	folderForm,
	inAnyFolder,
	insideFolder,
	isMatch,
	matchesPath,
	normalizeFolders,
};
