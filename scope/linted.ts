"use strict";

// WHICH FILES THIS RULE LOOKS AT IS ESLINT'S ANSWER, NOT OURS.
//
// One call — `lintFiles` with a rule filter that runs nothing — returns exactly
// the files the linted project's config covers: ESLint's own default ignores
// (`node_modules/`, `.git/`), the config's `files`, its `ignores`, and no descent
// into a folder the config ignores. Nothing here names a folder, an extension or
// a file: every policy is read from the project's ESLint config through the
// documented Node.js API.

import * as path from "node:path";

import { ESLint } from "eslint";

/** A linter that runs no rule: it only answers "which files do I lint". */
const readerOf = (cwd: string): ESLint =>
	new ESLint({ cwd, ruleFilter: () => false, errorOnUnmatchedPattern: false });

/** `All files matched by … are ignored`: ESLint's way of saying "an empty list". */
const isAllIgnored = (error: unknown): boolean =>
	error instanceof Error && /All files matched by .* are ignored/.test(error.message);

/** The native spelling of a POSIX path: every ESLint call takes one of each. */
const nativeOf = (file: string): string => file.split("/").join(path.sep);

/** The POSIX spelling of an absolute path: the form the manifest compares. */
const posixOf = (file: string): string => path.resolve(file).split(path.sep).join("/");

/** Every file ESLint lints under `dir`, absolute POSIX paths, sorted. */
const lintedUnder = async (dir: string): Promise<string[]> => {
	try {
		const results = await readerOf(dir).lintFiles([dir]);

		return results.map((result) => posixOf(result.filePath)).sort((left, right) => left.localeCompare(right));
	} catch (error) {
		if (isAllIgnored(error)) return [];
		throw error;
	}
};

/**
 * Every file ESLint lints under `cwd`, absolute POSIX paths, sorted. A project
 * whose config lists no file answers with an empty list — that is a fact about
 * the config, and the build turns it into a sentence.
 */
const lintedFiles = ({ cwd }: { cwd: string }): Promise<string[]> => lintedUnder(cwd);

export { isAllIgnored, lintedFiles, lintedUnder, nativeOf, posixOf };
