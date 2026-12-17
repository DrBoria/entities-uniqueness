"use strict";

// eu's OPTIONS: the base keys every md-code rule extends (from
// `@md-code/eslint-plugin/config`) and this rule's own keys, the evidence rubric
// those keys carry, one sentence per own key, and the two derivations the rule
// and the report read. NOTHING here validates, merges or freezes an option: the
// shared Value Object resolves raw options once, and `DEFAULTS` is the data it
// merges them over.
//
// THE EVIDENCE RUBRIC: what one agreement is WORTH, in the engine's own shapes.
// Kept beside the rule options, not inside them, so the categories, their
// weights and the confidence numbers can be read (and overridden) without
// parsing the option schema. The engine
// (`@md-code/utils/evidence/scoring`) reads `{ categories, confidence,
// threshold }`; the block below is that object as DATA.

import { checkConfig } from "@md-code/utils/evidence/scoring";
import type { CategoryConf, ConfidenceConf, ScoringConfig } from "@md-code/utils/evidence/scoring";
import type { ImportAlias } from "@md-code/utils/fs/aliases";

import { baseConfig } from "@md-code/eslint-plugin/config";
import type { MemoryBudget, OptionExtras, WorkerCounts } from "@md-code/eslint-plugin/config";
import { CATEGORY, RULE, VOCABULARY } from "@md-code/entities-uniqueness/constants";

// ═══ 1. The pair join's limits (not options: no verdict depends on them) ═════
// `maxPerEntity` keeps one popular key (`id`) from handing back thousands of
// pairs; the rest bound what the shared signs consider comparable.
const PAIR_LIMITS = {
	subsetMinFields: 2,
	intersectionMaxSizeDiff: 1,
	intersectionMinOverlap: 0.6,
	intersectionMinShared: 2,
	maxPerEntity: 40,
};

// ═══ 2. The evidence rubric ═════════════════════════════════════════════════
/** One rule: how much one instance counts as agreement and as evidence volume. */
const rule = (scoreWeight: number, evidenceWeight: number = scoreWeight): Readonly<{ scoreWeight: number; evidenceWeight: number }> => ({
	scoreWeight,
	evidenceWeight,
});

// ── The five categories, rule by rule ───────────────────────────────────────
// The listed model gives properties 0.25, methods 0.25, signature 0.20, values
// 0.15, inheritance 0.05 — 0.90 in total, and at 0.25 a pair whose properties
// agree perfectly could never reach the 0.5 cut (its ceiling would be 0.45 ×
// confidence). The data shape is the evidence an entity copy leaves behind, so
// `properties` carries the weight that makes a renamed shape a finding; the
// other four keep the model's relative order and sum with it to 1.
const CATEGORIES: Record<string, CategoryConf> = {
	[CATEGORY.Properties]: {
		weight: 0.6,
		rules: {
			[RULE.PropertyName]: rule(1.5),
			[RULE.PropertyType]: rule(4),
		},
	},
	[CATEGORY.Methods]: {
		weight: 0.15,
		rules: {
			[RULE.MethodName]: rule(2),
			[RULE.ParamType]: rule(4),
			[RULE.ParamCount]: rule(2),
			[RULE.ReturnType]: rule(3),
		},
	},
	[CATEGORY.Signature]: {
		weight: 0.15,
		rules: {
			[RULE.NameSpelling]: rule(2),
			[RULE.NameToken]: rule(2),
		},
	},
	[CATEGORY.Values]: {
		weight: 0.05,
		rules: {
			[RULE.SetMember]: rule(4),
			[RULE.Leaf]: rule(5),
		},
	},
	[CATEGORY.Inheritance]: {
		weight: 0.05,
		rules: {
			[RULE.Base]: rule(4, 5),
			[RULE.Alias]: rule(5, 5),
		},
	},
};

// How agreement turns into confidence: validity and volume, both stated here.
const CONFIDENCE: ConfidenceConf = { alpha: 1, beta: 1, m: 5, penaltyExponent: 1, decay: 0.5 };

// The one cut (`score = similarity × confidence`). Calibration is a later task.
const THRESHOLD = 0.41;

// A renamed method counts as the same method above this spelling similarity
// (`getUser` ~ `fetcUser` 0.875 is a rename; `fetchUser` ~ `getUser` 0.667 is
// not). The pairing and the graded name observation both read it.
const NEAR_MISS_FLOOR = 0.8;

/** The engine's own config: what `decide()` reads. */
const RUBRIC: ScoringConfig = { categories: CATEGORIES, confidence: CONFIDENCE, threshold: THRESHOLD };

// The report layer still asks for one number per category and for the two
// threshold words; both are derived here from the single config above.
const DEFAULT_WEIGHTS: Readonly<Record<string, number>> = Object.fromEntries(
	Object.entries(CATEGORIES).map(([id, category]) => [id, category.weight]),
);
const DEFAULT_THRESHOLDS: Readonly<{ error: number; warn: number }> = { error: THRESHOLD, warn: THRESHOLD };

/** The value-tree limits the products' value trees read, from the merged options. */
const treeLimitsOf = (options: { readonly normalization: TreeLimits }): Readonly<{ maxDepth: number; maxRefDepth: number; maxNodes: number }> => ({
	maxDepth: options.normalization.treeDepth,
	maxRefDepth: options.normalization.treeRefDepth,
	maxNodes: options.normalization.treeNodes,
});

// How many members make a group of duplicates. Three is the floor: two entities
// are an ordinary pair, never a group.
const GROUP_MIN_MEMBERS = 3;

// The prebuilt overview bundle's file name: the report reads it from the
// package's own build folder (`report/user-report/build/bundle.ts`).
const DEFAULT_BUNDLE_FILE = "bundle.prebuilt.js";

// ═══ 2b. The normalization limits (§5.4: a form is DATA) ════════════════════
// What one value tree may carry, so a pathological initializer (a deep literal,
// a long reference chain) cannot grow the form without end: past a limit the
// leaf is `unresolved`, never a bigger tree. The closure in `rules/index.ts`
// builds these from `DEFAULTS`; the pure `normalize` never holds a literal.
const DEFAULT_TREE_DEPTH = 12;
const DEFAULT_TREE_REF_DEPTH = 8;
const DEFAULT_TREE_NODES = 200;

// ═══ 3. The option tree ═════════════════════════════════════════════════════
// The base keys every rule has (its own paths, aliases, tsconfig, page,
// concurrency and memory budget) plus eu's own keys. Every value is plain data:
// the shared resolver merges a caller's options over this object.
const DEFAULTS = {
	...baseConfig,
	// The evidence rubric, as overridable data.
	categories: CATEGORIES,
	confidence: CONFIDENCE,
	decision: { threshold: THRESHOLD },
	// Member names that never take part in a comparison.
	ignoredMembers: [] as readonly string[],
	// Two file sets that are allowed to mirror each other (globbed pairs).
	knownDuplicates: [] as readonly (readonly string[])[],
	// The folders whose entities are compared with the linted ones. A folder may
	// sit outside the lint root; its own ESLint config decides which files it holds.
	entitiesFolder: [] as readonly string[],
	// How many members make a group of duplicates.
	groupMinMembers: GROUP_MIN_MEMBERS,
	// The prebuilt page bundle's file name inside the package's build folder.
	bundleFile: DEFAULT_BUNDLE_FILE,
	// §5.4: the limits one value tree may carry.
	normalization: {
		treeDepth: DEFAULT_TREE_DEPTH,
		treeRefDepth: DEFAULT_TREE_REF_DEPTH,
		treeNodes: DEFAULT_TREE_NODES,
	},
	// The two the base config names, derived from the one cut above.
	weights: DEFAULT_WEIGHTS,
	threshold: THRESHOLD,
	// Whether a cold run writes its progress line.
	progress: true,
};

/** One rule as a caller may write it: either weight may be left out. */
type RuleOption = Partial<{ scoreWeight: number; evidenceWeight: number }>;

/** One category as a caller may write it: only the keys that change. */
type CategoryOption = Partial<{ weight: number; rules: Record<string, RuleOption> }>;

/** One value-tree limit a caller may override (§5.4 form size). */
type TreeLimits = Partial<{ treeDepth: number; treeRefDepth: number; treeNodes: number }>;

/** The rule's options, every depth optional. */
type EntityUniquenessOptions = Partial<{
	files: readonly string[];
	categories: Record<string, CategoryOption>;
	confidence: Partial<ConfidenceConf>;
	decision: Partial<{ threshold: number }>;
	ignoredMembers: readonly string[];
	knownDuplicates: readonly (readonly string[])[];
	entitiesFolder: readonly string[];
	groupMinMembers: number;
	bundleFile: string;
	normalization: TreeLimits;
	tsconfig: string | null | readonly string[];
	aliases: readonly ImportAlias[];
	overviewPath: string | false | null;
	progress: boolean;
	concurrency: Partial<WorkerCounts>;
	memory: Partial<MemoryBudget>;
	weights: Readonly<Record<string, number>>;
	threshold: number;
}>;

/** The merged option tree: every field present, the caller's values on top. */
type MergedOptions = typeof DEFAULTS;

// ═══ 4. What the shared schema builder needs from eu ════════════════════════
// Two keys are wider than their defaults: `knownDuplicates` is a list of PAIRS
// of globs, `weights` is an open map of numbers. Every own key has a sentence,
// which is what an unknown key's error dictionary prints.
const OPTIONS: OptionExtras = {
	shapes: {
		weights: { type: "object", additionalProperties: { type: "number" } },
		knownDuplicates: { type: "array", items: { type: "array", items: { type: "string" } } },
	},
	descriptions: {
		categories: "The evidence categories and the weight of every rule in them.",
		confidence: "How raw agreement turns into a confidence number.",
		decision: "The decision thresholds.",
		"decision.threshold": "The score a pair must reach before the rule reports it.",
		ignoredMembers: "Member names that never take part in a comparison.",
		knownDuplicates: "Pairs of file globs whose duplication is known by construction.",
		entitiesFolder: "Canonical entity folders, outermost first.",
		groupMinMembers: "How many members make a group of duplicates.",
		bundleFile: "The file name of the prebuilt overview bundle.",
		normalization: "The limits one value tree may carry (§5.4: a form is data).",
		"normalization.treeDepth": "How deep an initializer is walked before the rest is `unresolved`.",
		"normalization.treeRefDepth": "How many reference hops one leaf follows before it is `unresolved`.",
		"normalization.treeNodes": "The whole-tree budget; beyond it every leaf is `unresolved`.",
		weights: "What agreement is worth, category by category.",
		threshold: "The score a pair must reach before the rule reports it.",
		progress: "Whether a cold run writes its progress line.",
	},
};

// ═══ 5. The rubric's derivation ═════════════════════════════════════════════
/** The validated engine config: an unknown category or rule id is a config error. */
const scoringOf = (options: MergedOptions): ScoringConfig =>
	checkConfig({ categories: options.categories, confidence: options.confidence, threshold: options.decision.threshold }, VOCABULARY);

export {
	CATEGORIES,
	CONFIDENCE,
	DEFAULT_BUNDLE_FILE,
	DEFAULT_THRESHOLDS,
	DEFAULT_WEIGHTS,
	DEFAULTS,
	GROUP_MIN_MEMBERS,
	NEAR_MISS_FLOOR,
	OPTIONS,
	PAIR_LIMITS,
	RUBRIC,
	THRESHOLD,
	scoringOf,
	treeLimitsOf,
	type EntityUniquenessOptions,
	type MergedOptions,
};
