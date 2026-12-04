"use strict";

// THE CORPUS: which files the index owns, and where the scope question is asked.
// The index is exactly what ESLint lints for this rule — the linter, not an
// option of this tool, answers "is this file mine" — and the walk below is that
// question, asked once per directory.

import fs from "node:fs/promises";
import path from "node:path";

import { ESLint } from "eslint";

import { relPosix, walk } from "@md-code/utils/fs";

import { ANY_PATH, PROBE_FILE, SCOPE_FILE_SUFFIXES, SCOPE_SKIP_DIRS } from "@md-code/entities-uniqueness/constants";

import { ruleEnabled } from "../config/rule-entry";

// ── THE SCOPE: WHICH FILES THIS RULE OWNS ───────────────────────────────────
// The question "is this file part of the rule's territory" is not ours to answer:
// the linter owns the answer, and it is exactly one call — `calculateConfigForFile`.
// A file whose config resolves to `undefined` is not linted, and the rule may still
// be off in the config it does get (see `ruleEnabled`).
//
// THE DIRECTORY WALK IS GENERIC. `walk` from `@md-code/utils/fs` lists the files;
// the only policy here is the two folders ESLint itself never lints
// (`SCOPE_SKIP_DIRS`). A directory the config ignores is dropped whole once,
// through the floored probe below, so its files are never asked about one by one.
//
// THE FLOORED INSTANCE. `isPathIgnored` in ESLint 9 is literally
// `calculateConfigForFile(path) === undefined`, and a directory path matches no
// `files` pattern at all — the root and every folder answer "ignored". So the
// ignore question is asked of the same linter with one extra `{ files: ["**"] }`
// block, which matches every path the config does not ignore. If the probe name
// inside a directory has no config there either, an ignore pattern is the only
// reason left.
//
// PATHS ARE POSIX AND ROOT-RELATIVE. The manifest compares paths as strings, so a
// file list from Windows must spell a nested file `sub/d.ts`, not `sub\d.ts`.

/** One file the index contains, as its manifest spells it. */
type ScopeEntry = {
	// Root-relative, POSIX separators — the form the manifest compares.
	path: string;
	mtimeMs: number;
	size: number;
};

/**
 * The two questions about a path: which config applies to it, and whether the
 * directories it holds are dropped by `ignores`. Different answers, different
 * calls.
 */
type ScopeProbe = {
	// undefined when no configuration matches the path — the linter would not lint it.
	configFor(abs: string): Promise<unknown | undefined>;
	// True only for an `ignores` match: the directory's files are not walked at all.
	ignored(abs: string): Promise<boolean>;
};

/**
 * The files of the index: what the linter lints under `rule` in `cwd`, sorted by
 * their root-relative POSIX path. A file is kept when its own config exists and
 * `rule` is live in it; a directory `probe.ignored` names is skipped whole.
 */
async function indexFiles(options: {
	cwd: string;
	probe: ScopeProbe;
	rule: string;
}): Promise<ScopeEntry[]> {
	const { cwd, probe, rule } = options;
	const files = walk(cwd, { exts: SCOPE_FILE_SUFFIXES, ignoreDirs: SCOPE_SKIP_DIRS, dot: true });
	const pruned = new Map<string, boolean>();
	const isIgnored = async (dir: string): Promise<boolean> => {
		const known = pruned.get(dir);
		if (known !== undefined) return known;
		const answer = await probe.ignored(dir);
		pruned.set(dir, answer);

		return answer;
	};
	const entries: ScopeEntry[] = [];
	for (const abs of files) {
		if (await isIgnored(path.dirname(abs))) continue;
		if (!ruleEnabled(await probe.configFor(abs), rule)) continue;
		const stat = await statOf(abs);
		if (stat === undefined) continue;
		entries.push({ path: relPosix(cwd, abs), mtimeMs: stat.mtimeMs, size: stat.size });
	}
	entries.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));

	return entries;
}

/** `stat`, or undefined when the file vanished between the walk and the call. */
const statOf = async (file: string): Promise<{ mtimeMs: number; size: number } | undefined> => {
	try {
		return await fs.stat(file);
	} catch {
		return undefined;
	}
};

/**
 * A probe backed by a real linter instance anchored on `cwd`. The ignore question
 * gets its own instance — the same config plus `{ files: [ANY_PATH] }` — built on
 * the first `ignored` call, so a caller that never prunes never pays for it.
 */
async function eslintProbeOf(cwd: string): Promise<ScopeProbe> {
	const eslint = new ESLint({ cwd });
	let floored: InstanceType<typeof ESLint> | undefined;
	const ignoreProbe = (): InstanceType<typeof ESLint> => {
		floored ??= new ESLint({ cwd, overrideConfig: [{ files: [ANY_PATH] }] });

		return floored;
	};

	return {
		configFor: async (abs: string): Promise<unknown | undefined> => eslint.calculateConfigForFile(abs),
		// `undefined` for the probe name ⇒ not `files`, since `**` reaches everything:
		// an ignore pattern is what is left.
		ignored: async (abs: string): Promise<boolean> =>
			(await ignoreProbe().calculateConfigForFile(path.join(abs, PROBE_FILE))) === undefined,
	};
}

export { eslintProbeOf, indexFiles, type ScopeEntry };
