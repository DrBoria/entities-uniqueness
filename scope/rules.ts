"use strict";

// WHICH OF THE LINTED FILES THIS RULE IS ON FOR.
//
// A file ESLint lints is not yet a file the rule answers about: the project may
// switch the rule off for a folder, or never configure it for a parser it does
// not use. `calculateConfigForFile` is the only authority on that question, one
// file at a time, so the index holds exactly the files the rule is live for.

import fs from "node:fs/promises";

import { ESLint } from "eslint";

import { relPosix } from "@md-code/utils/fs";

import { lintedFiles, nativeOf } from "./linted";

/** One file the index contains, as its manifest spells it. */
type ScopeEntry = {
	/** Root-relative, POSIX separators — the form the manifest compares. */
	path: string;
	mtimeMs: number;
	size: number;
};

/** A rule's entry in `config.rules`: a severity, or `[severity, ...options]`. */
const severityOf = (entry: unknown): unknown => (Array.isArray(entry) ? entry[0] : entry);

/** `off`, `0` and "no entry" all mean the same thing: this rule is not there. */
const isOn = (entry: unknown): boolean => {
	const severity = severityOf(entry);
	if (severity === undefined || severity === null) return false;
	if (typeof severity === "number") return severity !== 0;

	return severity !== "off" && severity !== "0";
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

/** Whether `rule` is live for a path whose config this is. */
const ruleEnabled = (config: unknown, rule: string): boolean => {
	if (!isRecord(config)) return false;
	const rules = config.rules;
	if (!isRecord(rules)) return false;

	return isOn(rules[rule]);
};

/** `stat`, or undefined when the file vanished between the lint and the call. */
const statOf = async (file: string): Promise<{ mtimeMs: number; size: number } | undefined> => {
	try {
		return await fs.stat(file);
	} catch {
		return undefined;
	}
};

/**
 * The linted files the rule is ON for: the config of each file is asked, and a
 * file whose entry is missing or `off` is not part of this index. This is the ONE
 * `lintFiles` call of a build. Sorted by their root-relative POSIX path, with the
 * stat the manifest diff needs.
 */
const scopeOf = async (options: { cwd: string; ruleId: string; linted?: readonly string[] }): Promise<ScopeEntry[]> => {
	const { cwd, ruleId } = options;
	const linted = options.linted ?? (await lintedFiles({ cwd }));
	const eslint = new ESLint({ cwd, errorOnUnmatchedPattern: false });
	const entries: ScopeEntry[] = [];
	for (const file of linted) {
		if (!ruleEnabled(await eslint.calculateConfigForFile(nativeOf(file)), ruleId)) continue;
		const stat = await statOf(nativeOf(file));
		if (stat === undefined) continue;
		entries.push({ path: relPosix(cwd, nativeOf(file)), mtimeMs: stat.mtimeMs, size: stat.size });
	}

	return entries.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
};

export { scopeOf, statOf, type ScopeEntry };
