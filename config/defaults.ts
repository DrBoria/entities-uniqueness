"use strict";

// Every default the rule has, in one object, and the JSON schema built from it.
//
// The rule takes ONE option object: a config carries only what it wants to
// change, everything else is read from `DEFAULTS`. `SCHEMA` is derived from the
// keys and the value shapes of `DEFAULTS`, recursively, so adding a key (or
// changing a default's type) changes the accepted schema too — there is no
// hand-kept list of option names to forget.
//
// Which files the rule reads is NOT an option: the index is exactly what ESLint
// lints for this rule (`index/workflow.ts` asks `indexFiles`), so the config that
// scopes the lint scopes the index too.

// The heap a run plans for, in MB. A script that never passes
// `--max-old-space-size` still gets a heap of gigabytes, so the process's own
// limit is the wrong number to measure against; this is the brief the tool works
// to, and the shared `heapBudget` falls back to the process limit for a caller
// that has none.
const DEFAULT_MEMORY_BUDGET = 512;

const DEFAULT_MEMORY = { budgetMb: DEFAULT_MEMORY_BUDGET, chunkFiles: 50 };

// The program a component is parsed with: how many files of one island are added
// at a time, and the smallest portion the heap watchdog may shrink it to. A
// component larger than `batchFiles` is parsed in portions cut at a depth level.
const DEFAULT_PROGRAM = { batchFiles: 400, minBatchFiles: 50 };

// Central tuning defaults for every numeric knob in the pipeline. Stages read
// their knobs from a `tuning` object threaded through their options; when a knob
// is absent they fall back to the matching default below, so partial overrides
// keep the rest of the defaults.
//
// decision-maker: signal weights + tier thresholds. `name` is the always-on part
// of the signature verdict (not a tab); `values` carries weight 0 because when it
// has evidence it decides the pair on its own (see decision-maker): a FULL match
// is the renamed-copy fast path, a partial match grades a values-only pair (two
// configs / enums) without diluting structural pairs.
const weights = { properties: 0.25, methods: 0.3, signature: 0.2, values: 0, name: 0.15, inheritance: 0.1 };
// Seriousness is the ONLY thing these two cuts decide: at or above `error` a
// finding is an ESLint error, at or above `warn` it is a warning, below `warn`
// it is not reported at all. What the finding IS (duplicate / partial / group)
// comes from the geometry of the two shapes, not from these numbers.
const thresholds = { error: 0.85, warn: 0.35 };

const sections = {
	// the pairs to compare (raw geometry, pre-decision). `maxPerEntity` is the hard
	// cap: one entity may be compared with at most this many partners, strongest
	// shared keys first — the index can legitimately hand back thousands.
	pairsToCompare: {
		subsetMinFields: 2,
		intersectionMaxSizeDiff: 1,
		intersectionMinOverlap: 0.6,
		intersectionMinShared: 2,
		maxPerEntity: 40,
	},

	// properties matcher
	properties: {
		jaccardWeight: 0.6,
		overlapWeight: 0.4,
		typeDiscount: 0.5,
		smallShapeUnion: 4,
		smallShapeDiscount: 0.15,
		genericShapeDiscount: 0.3,
		singleSharedDiscount: 0.5,
		tinyShapeDiscount: 0.5,
		tinyShapeMaxFields: 2,
		// Nominal-type discount: when the two entities carry different brand /
		// discriminant properties (boolean-literal fields like `__range: true`),
		// they are intentionally distinct nominal types, so shared data fields are
		// weak duplicate evidence. Pull the score down by this fraction.
		brandDiscount: 0.5,
	},

	// methods matcher. `nearMissFloor` is the name similarity a renamed member
	// must reach to be paired with its twin (0.8 = `getUser` ~ `fetchUser`).
	// A ceremony prefix is only recognized on a side that carries it uniformly on
	// at least `ceremonyMinMethods` names.
	methods: { jaccardWeight: 0.6, overlapWeight: 0.4, nearMissFloor: 0.8, ceremonyPrefixMinLength: 4, ceremonyPrefixSimilarity: 0.85, ceremonyMinMethods: 2 },

	// name matcher
	name: { levenshteinWeight: 0.5, tokenWeight: 0.5 },

	// signature matcher. `nearMissFloor` mirrors the methods one: a member whose
	// name was paired as a near miss still has its types graded.
	signature: { singleMethodDiscount: 0.3, nearMissFloor: 0.8 },

	// values matcher: a value tree smaller than this many nodes is not
	// discriminating evidence (a lone `{}` or scalar is not a "same values" fact).
	// `runDecay` is how much of a matched leaf a REPEAT of the same form keeps: the
	// k-th identical adjacent leaf is worth `runDecay^k` of the first, so a pile of
	// repeated leaves is one habit rather than that many independent values.
	values: { minTreeNodes: 3, runDecay: 0.5 },

	// filters
	filters: { frameworkResidualMinMeat: 4 },
};

// Shallow-merge one level deep per section: a partial override of a section
// keeps the missing keys from the defaults.
const mergeSection = (base, override) => ({ ...base, ...(override && typeof override === "object" ? override : {}) });

const resolveTuning = (override) => {
	const o = override && typeof override === "object" ? override : {};

	return {
		weights: mergeSection(weights, o.weights),
		thresholds: mergeSection(thresholds, o.thresholds),
		pairsToCompare: mergeSection(sections.pairsToCompare, o.pairsToCompare),
		properties: mergeSection(sections.properties, o.properties),
		methods: mergeSection(sections.methods, o.methods),
		name: mergeSection(sections.name, o.name),
		signature: mergeSection(sections.signature, o.signature),
		values: mergeSection(sections.values, o.values),
		filters: mergeSection(sections.filters, o.filters),
	};
};

// The option object: one key per option, the value is its default. Legacy
// spellings are accepted (the schema needs their keys), never documented, and
// are folded into their canonical name by `withDefaults` before the engine sees
// the object — so a lint never fails on them.
const DEFAULTS = {
	ignoredProperties: [],
	tsconfig: null,
	requireExported: false,
	ignoredMembers: [],
	knownDuplicates: [],
	weights,
	thresholds,
	tuning: sections,
	memoryBudget: DEFAULT_MEMORY_BUDGET,
	memory: DEFAULT_MEMORY,
	// The heap fractions a run reports as it grows. The shared watchdog answers
	// which steps a measurement crossed; this list is the report's own policy.
	memoryWatchSteps: [0.7, 0.8, 0.9] as readonly number[],
	program: DEFAULT_PROGRAM,
	// Confidence band that makes the runner-up a genuine tie (findings.ts).
	canonTie: 0.05,
	// Rows per `IN (…)`: SQLite's parameter cap is real, so the store chunks by this.
	queryBatch: 400,
	// How old a builder's heartbeat may get before a waiter treats the build as
	// dead and starts its own. Not a limit on the build: a dead pid is caught at
	// once, so this window only ages a heartbeat that stopped, and it must outlast
	// the longest silent phase (the compare over the whole corpus).
	builderLivenessMs: 1800000,
	// The interactive page of a run; `false` turns it off, a path names another file.
	overviewPath: false as string | false,
	overview: false,
	report: false,
	progress: true,
	pairs: false,
	verbose: false,
	maxPairsPerFinding: 50,
	pairsPerFinding: 50,
	catalog: {},
};

type EntityUniquenessOptions = Partial<typeof DEFAULTS>;

const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// `context.options[0]` with the defaults under it and the legacy spellings
// resolved into the canonical keys (`memoryBudget` → `memory.budgetMb`,
// `ignoredProperties` → `ignoredMembers`, `overview`/`report` → `overviewPath`).
//
// A LEGACY KEY IS NOT OVERRIDDEN BY THE SCHEMA DEFAULT: ESLint merges
// `defaultOptions` UNDER the config, so `overviewPath: false` is present even when
// the user wrote only `overview: "out.html"`. A boolean is therefore read as
// "unset" while a legacy key names a path; `false` keeps its meaning (no page)
// only when nothing names one.
const withDefaults = (raw) => {
	const given = isRecord(raw) ? raw : {};
	const memory = isRecord(given.memory) ? given.memory : {};
	const program = isRecord(given.program) ? given.program : {};
	const budgetMb = given.memoryBudget ?? memory.budgetMb ?? DEFAULTS.memory.budgetMb;
	const legacyPage = typeof given.overview === "string" ? given.overview : typeof given.report === "string" ? given.report : undefined;
	const overviewPath =
		typeof given.overviewPath === "string" ? given.overviewPath : legacyPage ?? given.overviewPath ?? DEFAULTS.overviewPath;

	return {
		...DEFAULTS,
		...given,
		ignoredMembers: Array.isArray(given.ignoredProperties) ? given.ignoredProperties : given.ignoredMembers ?? DEFAULTS.ignoredMembers,
		overviewPath,
		memory: { ...DEFAULTS.memory, ...memory, budgetMb },
		program: { ...DEFAULTS.program, ...program },
	};
};

// A value → the JSON schema that accepts it. `null` means "unset or a string"
// (`tsconfig`); a boolean default can also be a path string
// (`overviewPath: false` turns the page off, a string names it). An object with
// keys becomes a nested object schema with the same keys — the option tree is
// the default tree, recursively — while an object without keys (`catalog`) stays
// open, because nothing else knows what may go in it.
const schemaOf = (value) => {
	if (value === null) return { type: ["string", "null"] };
	if (Array.isArray(value)) return { type: "array" };
	if (typeof value === "boolean") return { type: ["boolean", "string"] };
	if (typeof value === "object") {
		const nested = schemaProperties(value);

		return Object.keys(nested).length === 0
			? { type: "object" }
			: { type: "object", properties: nested, additionalProperties: false };
	}

	return { type: typeof value };
};

const schemaProperties = (value) => Object.fromEntries(Object.entries(value).map(([key, item]) => [key, schemaOf(item)]));

const SCHEMA = { type: "object", properties: schemaProperties(DEFAULTS), additionalProperties: false };

export {
	DEFAULT_MEMORY,
	DEFAULT_MEMORY_BUDGET,
	DEFAULTS,
	SCHEMA,
	resolveTuning,
	thresholds,
	weights,
	withDefaults,
};
export type { EntityUniquenessOptions };
