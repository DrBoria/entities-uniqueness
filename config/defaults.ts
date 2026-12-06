"use strict";

// Every OPTION of the rule in one place: the defaults, the schema built from them,
// and the two merges that read them. The numbers the verdict turns on — the rubric
// below — live in this same file.

// THE EVIDENCE RUBRIC: what one agreement is WORTH, in the engine's own shapes.
//
// Kept above the rule options, not inside them, so the categories, their
// weights and the confidence numbers can be read (and overridden) without
// parsing the option schema. The engine
// (`@md-code/utils/evidence/scoring`) reads `{ categories, confidence,
// threshold }`; the block below is that object as DATA.

import { checkConfig } from "@md-code/utils/evidence/scoring";
import type { CategoryConf, ConfidenceConf, ScoringConfig } from "@md-code/utils/evidence/scoring";
import { CATEGORY, RULE, TOOL, VOCABULARY } from "@md-code/entities-uniqueness/constants";

// ═══ 1. Scan and report tunables (not part of the verdict) ══════════════════
const DEFAULT_MEMORY_BUDGET = 512;
const DEFAULT_MEMORY = Object.freeze({ budgetMb: DEFAULT_MEMORY_BUDGET, chunkFiles: 50 });
// How many files of one island are parsed at a time, and the smallest portion the heap watchdog may shrink that to.
const DEFAULT_PROGRAM = Object.freeze({ batchFiles: 400, minBatchFiles: 50 });
// The heap fractions a run reports as it grows.
const MEMORY_WATCH_STEPS: readonly number[] = Object.freeze([0.7, 0.8, 0.9]);
// One SQL round trip carries at most this many paths/keys (SQLite's cap is 999).
const DEFAULT_QUERY_BATCH = 400;
// How old a builder's heartbeat may get before a waiter treats the build as dead.
const DEFAULT_BUILDER_LIVENESS_MS = 1800000;
// The row the index stores for a finding. It is NOT the ESLint severity: the
// consumer's config owns that, and the descriptor never carries a number.
const DEFAULT_SEVERITY = 1;

// The pair join's limits: which sign-joined pairs the detector hands to the
// matcher. `maxPerEntity` keeps one popular key (`id`) from handing back
// thousands of pairs; the rest bound what the sign join considers comparable.
const PAIR_LIMITS = Object.freeze({
	subsetMinFields: 2,
	intersectionMaxSizeDiff: 1,
	intersectionMinOverlap: 0.6,
	intersectionMinShared: 2,
	maxPerEntity: 40,
});

// ═══ 2. The evidence rubric ═════════════════════════════════════════════════
/** One rule: how much one instance counts as agreement and as evidence volume. */
const rule = (scoreWeight: number, evidenceWeight: number = scoreWeight) =>
	Object.freeze({ scoreWeight, evidenceWeight });

// ── The five categories, rule by rule ───────────────────────────────────────
// The listed model gives properties 0.25, methods 0.25, signature 0.20, values
// 0.15, inheritance 0.05 — 0.90 in total, and at 0.25 a pair whose properties
// agree perfectly could never reach the 0.5 cut (its ceiling would be 0.45 ×
// confidence). The data shape is the evidence an entity copy leaves behind, so
// `properties` carries the weight that makes a renamed shape a finding; the
// other four keep the model's relative order and sum with it to 1.
const CATEGORIES: Record<string, CategoryConf> = Object.freeze({
	[CATEGORY.Properties]: Object.freeze({
		weight: 0.6,
		rules: Object.freeze({
			[RULE.PropertyName]: rule(1.5),
			[RULE.PropertyType]: rule(4),
		}),
	}),
	[CATEGORY.Methods]: Object.freeze({
		weight: 0.15,
		rules: Object.freeze({
			[RULE.MethodName]: rule(2),
			[RULE.ParamType]: rule(4),
			[RULE.ParamCount]: rule(2),
			[RULE.ReturnType]: rule(3),
		}),
	}),
	[CATEGORY.Signature]: Object.freeze({
		weight: 0.15,
		rules: Object.freeze({
			[RULE.NameSpelling]: rule(2),
			[RULE.NameToken]: rule(2),
		}),
	}),
	[CATEGORY.Values]: Object.freeze({
		weight: 0.05,
		rules: Object.freeze({
			[RULE.SetMember]: rule(4),
			[RULE.Leaf]: rule(5),
		}),
	}),
	[CATEGORY.Inheritance]: Object.freeze({
		weight: 0.05,
		rules: Object.freeze({
			[RULE.Base]: rule(4, 5),
			[RULE.Alias]: rule(5, 5),
		}),
	}),
});

// How agreement turns into confidence: validity and volume, both stated here.
const CONFIDENCE: ConfidenceConf = Object.freeze({ alpha: 1, beta: 1, m: 5, penaltyExponent: 1, decay: 0.5 });

// The one cut (`score = similarity × confidence`). Calibration is a later task.
const THRESHOLD = 0.41;

// A renamed method counts as the same method above this spelling similarity
// (`getUser` ~ `fetcUser` 0.875 is a rename; `fetchUser` ~ `getUser` 0.667 is
// not). The pairing and the graded name observation both read it.
const NEAR_MISS_FLOOR = 0.8;

/** The engine's own config: what `decide()` reads. */
const RUBRIC: ScoringConfig = Object.freeze({ categories: CATEGORIES, confidence: CONFIDENCE, threshold: THRESHOLD });

// The report layer still asks for one number per category and for the two
// threshold words; both are derived here from the single config above.
const DEFAULT_WEIGHTS: Readonly<Record<string, number>> = Object.freeze(
	Object.fromEntries(Object.entries(CATEGORIES).map(([id, category]) => [id, category.weight])),
);
const DEFAULT_THRESHOLDS: Readonly<{ error: number; warn: number }> = Object.freeze({ error: THRESHOLD, warn: THRESHOLD });

// ═══ 3. The option tree ═════════════════════════════════════════════════════
// Every value is a plain object of plain values: the merge below reaches every depth.
const OPTIONS = Object.freeze({
	categories: CATEGORIES,
	confidence: CONFIDENCE,
	decision: Object.freeze({ threshold: THRESHOLD }),
	// Member names that never take part in a comparison.
	ignoredMembers: Object.freeze([]) as readonly string[],
	// Two file sets that are allowed to mirror each other (globbed pairs).
	knownDuplicates: Object.freeze([]) as readonly (readonly string[])[],
	// The folders whose entities are compared with the linted ones. A folder may
	// sit outside the lint root; its own ESLint config decides which files it holds.
	entitiesFolder: Object.freeze([]) as readonly string[],
	// How many members make a group of duplicates. Three is the floor: two
	// entities are an ordinary pair, never a group.
	groupMinMembers: 3,
	// The tsconfig the parser resolves aliases through; `null` = the default.
	tsconfig: null as string | null,
	// Only exported entities are indexed.
	requireExported: false,
	indexPath: `node_modules/.cache/md-code/${TOOL}`, // the index folder, relative to the linted root
	indexFile: "entities.sqlite", // the index's file inside that folder
	importsFile: "imports.sqlite", // the import graph's file in the same folder
	bundleFile: "bundle.prebuilt.js", // the prebuilt report bundle's file name
	// The page. OFF by default (no report unless a config names a path).
	overviewPath: false as string | false,
	// Report build progress in stderr.
	progress: true,
	// Peak memory the build plans for, and how many files one transaction parses.
	memory: DEFAULT_MEMORY,
	// How many paths one SQL statement carries.
	queryBatch: DEFAULT_QUERY_BATCH,
	// How old a builder's heartbeat may get before a waiter starts its own build.
	builderLivenessMs: DEFAULT_BUILDER_LIVENESS_MS,
});

// The options plus the scan tunables the tool reads; `thresholds` is not an option.
const DEFAULTS = Object.freeze({
	...OPTIONS,
	program: DEFAULT_PROGRAM,
	memoryWatchSteps: MEMORY_WATCH_STEPS,
	thresholds: Object.freeze({ error: THRESHOLD, warn: THRESHOLD }),
});

/** The artifact locations a caller may move, read off the defaults they are declared with. */
type ArtifactPaths = Pick<typeof OPTIONS, "indexPath" | "indexFile" | "importsFile" | "bundleFile">;

/** One rule as a caller may write it: either weight may be left out. */
type RuleOption = Partial<{ scoreWeight: number; evidenceWeight: number }>;

/** One category as a caller may write it: only the keys that change. */
type CategoryOption = Partial<{ weight: number; rules: Record<string, RuleOption> }>;

/** The rule's options, every depth optional. */
type EntityUniquenessOptions = Partial<ArtifactPaths & {
	categories: Record<string, CategoryOption>;
	confidence: Partial<ConfidenceConf>;
	decision: Partial<{ threshold: number }>;
	ignoredMembers: readonly string[];
	knownDuplicates: readonly (readonly string[])[];
	entitiesFolder: readonly string[];
	groupMinMembers: number;
	tsconfig: string | null;
	requireExported: boolean;
	overviewPath: string | false;
	progress: boolean;
	memory: Partial<{ budgetMb: number; chunkFiles: number }>;
	queryBatch: number;
	builderLivenessMs: number;
}>;

/** The merged option tree: every field present, the caller's values on top. */
type MergedOptions = ArtifactPaths & {
	readonly categories: Record<string, CategoryConf>;
	readonly confidence: ConfidenceConf;
	readonly decision: Readonly<{ threshold: number }>;
	readonly ignoredMembers: readonly string[];
	readonly entitiesFolder: readonly string[];
	readonly knownDuplicates: readonly (readonly string[])[];
	readonly groupMinMembers: number;
	readonly tsconfig: string | null;
	readonly requireExported: boolean;
	readonly overviewPath: string | false;
	readonly progress: boolean;
	readonly memory: Readonly<{ budgetMb: number; chunkFiles: number }>;
	readonly queryBatch: number;
	readonly builderLivenessMs: number;
};

// ═══ 4. The schema, derived from the default of every option ════════════════
// The value decides the shape: `null` is "path or nothing", an array "list", and a
// number "number"; nested objects forbid unknown keys, so a typo is a config error.
const FIXED_SHAPES: Readonly<Record<string, Record<string, unknown>>> = Object.freeze({
	string: { type: "string" },
	number: { type: "number" },
	boolean: { type: "boolean" },
	undefined: { type: "object" },
});

const schemaOf = (value: unknown): Record<string, unknown> => {
	if (value === null) return { type: ["string", "null"] };
	if (Array.isArray(value)) return { type: "array", items: { type: "string" } };
	if (typeof value !== "object") return FIXED_SHAPES[typeof value] ?? { type: typeof value };
	const properties = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, nested]) => [key, schemaOf(nested)]));

	return Object.keys(properties).length === 0 ? { type: "object" } : { type: "object", properties, additionalProperties: false };
};

// `overviewPath` is `false` (no page) or the file to write; `knownDuplicates` is
// a list of PAIRS of globs, so its items are arrays.
const SPECIAL_SHAPES: Readonly<Record<string, Record<string, unknown>>> = Object.freeze({
	overviewPath: { type: ["boolean", "string"] },
	knownDuplicates: { type: "array" },
});

const propertySchema = ([key, value]: [string, unknown]): [string, Record<string, unknown>] => [
	key,
	SPECIAL_SHAPES[key] ?? schemaOf(value),
];

const SCHEMA = Object.freeze({
	type: "object",
	properties: Object.fromEntries(Object.entries(OPTIONS).map(propertySchema)),
	additionalProperties: false,
});

// ═══ 5. The two merges ══════════════════════════════════════════════════════
/** A plain object: the shape a caller writes an override with. */
const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	const prototype: unknown = Object.getPrototypeOf(value);

	return prototype === Object.prototype || prototype === null;
};

/** `override` merged over `base` at EVERY depth; a non-object replaces, `undefined` is skipped. */
const mergeInto = (base: unknown, override: unknown): unknown => {
	if (!isPlainRecord(base) || !isPlainRecord(override)) return override === undefined ? base : override;
	const merged: Record<string, unknown> = { ...base };
	for (const [key, value] of Object.entries(override)) {
		if (value !== undefined) merged[key] = isPlainRecord(value) ? mergeInto(base[key], value) : value;
	}

	return merged;
};

/** A caller's options merged over the defaults. */
const optionsOf = (input: EntityUniquenessOptions | null | undefined): MergedOptions =>
	mergeInto(OPTIONS, input ?? {}) as MergedOptions;

/** The validated engine config: an unknown category or rule id is a config error. */
const scoringOf = (input: EntityUniquenessOptions | null | undefined): ScoringConfig => {
	const options = optionsOf(input);

	return checkConfig(
		{ categories: options.categories, confidence: options.confidence, threshold: options.decision.threshold },
		VOCABULARY,
	);
};

export {
	CATEGORIES,
	CONFIDENCE,
	DEFAULT_BUILDER_LIVENESS_MS,
	DEFAULT_MEMORY,
	DEFAULT_MEMORY_BUDGET,
	DEFAULT_PROGRAM,
	DEFAULT_QUERY_BATCH,
	DEFAULT_SEVERITY,
	DEFAULT_THRESHOLDS,
	DEFAULT_WEIGHTS,
	DEFAULTS,
	MEMORY_WATCH_STEPS,
	NEAR_MISS_FLOOR,
	OPTIONS,
	PAIR_LIMITS,
	RUBRIC,
	SCHEMA,
	THRESHOLD,
	optionsOf,
	scoringOf,
	type EntityUniquenessOptions,
	type MergedOptions,
};
