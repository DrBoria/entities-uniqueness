"use strict";

// WHICH FILES A CONFIGURED FOLDER HOLDS.
//
// A folder INSIDE the project is answered by the list the run already has: a
// prefix filter over the linted files. A folder OUTSIDE the project is its own
// lint root, so an instance anchored on it asks its own ESLint config, and its
// own `ignores` decide what it holds.
//
// Nothing here names an extension, a folder or an ignore pattern: the config
// that applies to the folder is the only policy.

import * as path from "node:path";

import { isWithin, relPosix } from "@md-code/utils/fs";

import { lintedUnder, nativeOf, posixOf } from "./linted";
import { statOf } from "./rules";
import type { ScopeEntry } from "./rules";

/**
 * The files of one configured folder, absolute POSIX: the scope's own files under
 * it when it lives inside `cwd`, the folder's own lint answer when it does not.
 */
const filesOfFolder = async (options: {
	cwd: string;
	folder: string;
	linted: readonly string[];
}): Promise<string[]> => {
	const { cwd, folder, linted } = options;
	const dir = path.resolve(cwd, folder);
	if (!isWithin(dir, [cwd])) return lintedUnder(dir);
	const own = posixOf(dir);

	return linted.filter((file) => file.startsWith(`${own}/`));
};

/**
 * The configured folders as manifest entries. A file outside the lint root gets
 * the same root-relative POSIX spelling as one inside it; a folder ESLint lints
 * no file of answers with an empty list, and the build turns it into a sentence.
 */
const folderEntriesOf = async (options: {
	cwd: string;
	folders: readonly string[];
	linted: readonly string[];
}): Promise<{ entries: ScopeEntry[]; missing: string[] }> => {
	const entries: ScopeEntry[] = [];
	const missing: string[] = [];
	const seen = new Set<string>();
	for (const folder of options.folders) {
		const files = await filesOfFolder({ cwd: options.cwd, folder, linted: options.linted });
		if (files.length === 0) {
			missing.push(folder);
			continue;
		}
		for (const file of files) {
			const rel = relPosix(options.cwd, nativeOf(file));
			if (seen.has(rel)) continue;
			const stat = await statOf(nativeOf(file));
			if (stat === undefined) continue;
			seen.add(rel);
			entries.push({ path: rel, mtimeMs: stat.mtimeMs, size: stat.size });
		}
	}

	return { entries, missing };
};

export { filesOfFolder, folderEntriesOf };
