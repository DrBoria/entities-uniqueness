"use strict";

// ── THE OPTIONS, RESOLVED ONCE PER PROCESS ──────────────────────────────────
//
// `resolveOptions` turns the rule's raw options into the plain object both the
// rule and the worker read. It runs ONCE: the resolved object travels over the
// thread channel as JSON and the worker only CHECKS its shape
// (`optionsFromJson`). Resolving a second time would be a silent reset — the
// resolved object carries `scoring`, not `categories`, so a second merge with
// the defaults would see no override at all and hand back the rubric.
//
// Every number that decides a verdict is in `scoring` (validated against the
// vocabulary in `constants.ts`), and the worker uses that object as it is.

import * as path from "node:path";

import { checkConfig } from "@md-code/utils/evidence/scoring";
import type { ScoringConfig } from "@md-code/utils/evidence/scoring";
import type { ImportAlias } from "@md-code/utils/import-graph";
import { canonicalRoot, relPosix } from "@md-code/utils/fs";

import { assertKnownKeys } from "@md-code/eslint-plugin/options";
import { DEFAULTS, OPTIONS, optionsOf, scoringOf } from "@md-code/entities-uniqueness/config/defaults";
import type { EntityUniquenessOptions } from "@md-code/entities-uniqueness/config/defaults";
import { VOCABULARY } from "@md-code/entities-uniqueness/constants";

/** What the rule hands in: its options, plus the directory the run started in. */
type Input = EntityUniquenessOptions & { root?: string };

/** The resolved options: plain JSON data, the same in the rule and in the worker. */
type Options = {
	readonly root: string;
	readonly ignoredMembers: readonly string[];
	readonly knownDuplicates: readonly (readonly string[])[];
	readonly canonFolders: readonly string[];
	readonly groupMinMembers: number;
	readonly tsconfig: string | null;
	readonly aliases: readonly ImportAlias[];
	readonly requireExported: boolean;
	readonly overviewPath: string | null;
	readonly progress: boolean;
	readonly memory: Readonly<{ budgetMb: number; chunkFiles: number }>;
	readonly program: Readonly<{ batchFiles: number; minBatchFiles: number }>;
	readonly queryBatch: number;
	readonly builderLivenessMs: number;
	readonly scoring: ScoringConfig;
	readonly weights: Readonly<Record<string, number>>;
	readonly thresholds: Readonly<{ error: number; warn: number }>;
	readonly indexPath: string;
	readonly indexFile: string;
	readonly indexDir: string;
	readonly dbFile: string;
	readonly importsFile: string;
};

/** A JSON object: what `JSON.parse` hands back for one. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is readonly string[] =>
	Array.isArray(value) && value.every((entry: unknown) => typeof entry === "string");

/** `knownDuplicates`: a list of PAIRS of globs. */
const isPairArray = (value: unknown): value is readonly (readonly string[])[] =>
	Array.isArray(value) && value.every((entry: unknown) => isStringArray(entry));

/** `aliases`: a list of `{ name, location }` pairs. */
const isAliasArray = (value: unknown): value is readonly ImportAlias[] =>
	Array.isArray(value) && value.every((entry: unknown) => isRecord(entry) && typeof entry.name === "string" && typeof entry.location === "string");

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Every field `resolveOptions` writes, checked — a missing one is a broken channel. */
const isOptions = (value: unknown): value is Options => {
	if (!isRecord(value)) return false;
	const memory = value.memory;
	const program = value.program;
	const thresholds = value.thresholds;

	return (
		typeof value.root === "string" &&
		isStringArray(value.ignoredMembers) &&
		isStringArray(value.canonFolders) &&
		isPairArray(value.knownDuplicates) &&
		isNumber(value.groupMinMembers) &&
		(value.tsconfig === null || typeof value.tsconfig === "string") &&
		isAliasArray(value.aliases) &&
		typeof value.requireExported === "boolean" &&
		(value.overviewPath === null || typeof value.overviewPath === "string") &&
		typeof value.progress === "boolean" &&
		isRecord(memory) &&
		isNumber(memory.budgetMb) &&
		isNumber(memory.chunkFiles) &&
		isRecord(program) &&
		isNumber(program.batchFiles) &&
		isNumber(program.minBatchFiles) &&
		isNumber(value.queryBatch) &&
		isNumber(value.builderLivenessMs) &&
		isRecord(value.scoring) &&
		isRecord(value.weights) &&
		isRecord(thresholds) &&
		isNumber(thresholds.error) &&
		isNumber(thresholds.warn) &&
		typeof value.indexPath === "string" &&
		typeof value.indexFile === "string" &&
		typeof value.indexDir === "string" &&
		typeof value.dbFile === "string" &&
		typeof value.importsFile === "string"
	);
};

/**
 * The options the worker was handed, checked and validated — never re-defaulted.
 * The engine config is re-checked so a malformed object fails loudly here instead
 * of scoring with nonsense; no default is applied to any field.
 */
const optionsFromJson = (data: unknown): Options => {
	if (!isOptions(data)) throw new Error("options: the resolved object is malformed");

	return { ...data, scoring: Object.freeze(checkConfig(data.scoring, VOCABULARY)) };
};

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/** One configured folder in the form every path is compared in: root-relative, POSIX. */
const folderForm = (root: string, folder: string): string => {
	let value = String(folder).trim().split("\\").join("/");
	while (value.startsWith("./")) value = value.slice(2);
	if (path.isAbsolute(value)) value = relPosix(canonicalRoot(root), canonicalRoot(value));

	return value.replace(/\/+$/, "");
};

/** From the rule's raw options to the resolved object: defaults merged, paths absolute. */
const buildOptions = (given: Input): Options => {
	const root = canonicalRoot(String(given.root ?? process.cwd()));
	const { root: _root, ...optionInput } = given;
	assertKnownKeys(OPTIONS, optionInput, "options");
	const options = optionsOf(given);
	const scoring = scoringOf(given);
	const indexDir = path.resolve(root, String(options.indexPath));
	const memory = options.memory;
	const program = DEFAULTS.program;

	return {
		root,
		ignoredMembers: strings(options.ignoredMembers),
		knownDuplicates: Array.isArray(options.knownDuplicates) ? options.knownDuplicates.map((pair) => [...pair]) : [],
		canonFolders: strings(options.entitiesFolder).map((folder) => folderForm(root, folder)).filter(Boolean),
		// Never fewer than two members: one node is not a group at all.
		groupMinMembers: Math.max(2, Number(options.groupMinMembers ?? DEFAULTS.groupMinMembers)),
		tsconfig: options.tsconfig ? path.resolve(root, String(options.tsconfig)) : null,
		// Kept as written: a location is spelled against the root, and one outside it (`../core`) stays relative too.
		aliases: Array.isArray(options.aliases) ? options.aliases.map((alias) => ({ name: String(alias.name).trim(), location: String(alias.location).trim() })) : [],
		requireExported: options.requireExported === true,
		overviewPath: options.overviewPath ? path.resolve(root, String(options.overviewPath)) : null,
		progress: options.progress !== false,
		memory: {
			budgetMb: Number(memory?.budgetMb ?? DEFAULTS.memory.budgetMb),
			chunkFiles: Math.max(1, Number(memory?.chunkFiles ?? DEFAULTS.memory.chunkFiles)),
		},
		program: {
			batchFiles: Math.max(1, Number(program.batchFiles)),
			minBatchFiles: Math.max(1, Number(program.minBatchFiles)),
		},
		queryBatch: Math.max(1, Number(options.queryBatch ?? DEFAULTS.queryBatch)),
		builderLivenessMs: Math.max(1, Number(options.builderLivenessMs ?? DEFAULTS.builderLivenessMs)),
		// THE ENGINE'S CONFIG: validated against the vocabulary, so an unknown
		// category or rule id is a config error instead of a silently ignored weight.
		scoring,
		weights: Object.fromEntries(Object.entries(scoring.categories).map(([id, category]) => [id, category.weight])),
		thresholds: { error: scoring.threshold, warn: scoring.threshold },
		indexPath: indexDir,
		indexFile: String(options.indexFile),
		indexDir,
		dbFile: path.join(indexDir, String(options.indexFile)),
		importsFile: path.join(indexDir, String(options.importsFile)),
	};
};

/**
 * The rule's options, resolved once: the rule reads this and the worker receives
 * it as is. Handed an object that is ALREADY resolved (the rule's own output, or
 * its JSON round trip) it checks and returns it unchanged — resolving twice can
 * never quietly swap the caller's threshold and weights back to the defaults.
 */
const resolveOptions = (input: Input | Options | null | undefined): Options =>
	isOptions(input) ? optionsFromJson(input) : buildOptions(input ?? {});

export { optionsFromJson, resolveOptions, type Input, type Options };
