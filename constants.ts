"use strict";

// The ONE vocabulary of the entities report. Every word the tool says — a
// signal name, a verdict, a repair verb, a diff-row kind — is written here once
// and read back by the terminal report, the HTML page and the log, so
// "properties 1.00" in a message and the blue bar in the picture are the same
// thing. The engine (matcher, decision-maker) keeps its own numeric knobs in
// `tuning.js`; this file is only the WORDS and the generic diff limits.

// ═══ 1. The five comparison signals ═════════════════════════════════════════
// Entities are compared as OBJECTS/TYPES, not functions: the shape (properties),
// the behaviour (methods), the call signatures INCLUDING the entity name (a name
// is part of a signature, not a verdict of its own), the VALUES the entity stands
// for (deep-compared trees), and the heritage (extends / implements / alias).
const SIGNAL = Object.freeze({
	Properties: "properties",
	Methods: "methods",
	Signature: "signature",
	Values: "values",
	Inheritance: "inheritance",
	// The name is evidence, not a verdict tab: it is folded into the signature
	// verdict (a name IS part of a signature) and never shown on its own.
	Name: "name",
});

const SIGNAL_ORDER = Object.freeze([
	SIGNAL.Properties,
	SIGNAL.Methods,
	SIGNAL.Signature,
	SIGNAL.Values,
	SIGNAL.Inheritance,
]);

// ═══ 1a. The evidence vocabulary ════════════════════════════════════════════
// A verdict is produced ONLY by the generic scoring engine
// (`@md-code/utils/evidence/scoring`): categories, each holding rules, every rule
// naming one comparison. The ids live here, the numbers in `config/defaults.ts`.
const CATEGORY = Object.freeze({
	Properties: "properties",
	Methods: "methods",
	Signature: "signature",
	Values: "values",
	Inheritance: "inheritance",
});

/** What one comparison ended as, in the engine's own words. */
const EVIDENCE_STATE = Object.freeze({
	Match: "match",
	Mismatch: "mismatch",
	Partial: "partial",
	Unavailable: "unavailable",
	NotApplicable: "notApplicable",
});

const RULE = Object.freeze({
	// properties: the data shape, paired by name
	PropertyName: "properties.propertyName",
	PropertyType: "properties.propertyType",
	// methods: the behaviour vocabulary and its signatures
	MethodName: "methods.methodName",
	ParamType: "methods.paramType",
	ParamCount: "methods.paramCount",
	ReturnType: "methods.returnType",
	// signature: the entity name, spelled and worded
	NameSpelling: "signature.nameSpelling",
	NameToken: "signature.nameToken",
	// values: the literal the entity stands for
	SetMember: "values.setMember",
	Leaf: "values.leaf",
	// inheritance: shared bases, and an alias of the other side
	Base: "inheritance.base",
	Alias: "inheritance.alias",
});

/** The rules of each category, in the order the report reads them. */
const CATEGORY_RULES = Object.freeze({
	[CATEGORY.Properties]: Object.freeze([RULE.PropertyName, RULE.PropertyType]),
	[CATEGORY.Methods]: Object.freeze([RULE.MethodName, RULE.ParamType, RULE.ParamCount, RULE.ReturnType]),
	[CATEGORY.Signature]: Object.freeze([RULE.NameSpelling, RULE.NameToken]),
	[CATEGORY.Values]: Object.freeze([RULE.SetMember, RULE.Leaf]),
	[CATEGORY.Inheritance]: Object.freeze([RULE.Base, RULE.Alias]),
});

/** The engine's vocabulary: which categories exist and which rules each holds. */
const VOCABULARY = Object.freeze({
	categories: Object.freeze(Object.values(CATEGORY)),
	rules: CATEGORY_RULES,
});

// Member names that describe the TYPE itself, not one of its members: `new` and
// `call` are what a class or a callable type may be called with, so two
// unrelated types "share" them. Never compared, never counted.
const MEMBER_NOISE = Object.freeze(["new", "call"]);

// ═══ 1b. Sign keys — the SQL index's own vocabulary ═════════════════════════
// A sign row is (path, key, entity, count): one entity is indexed under each of
// its signs, and two entities sharing a sign are a pair to compare. The key
// spelling is a FORMAT, so it lives with the words, not with the numbers.
const SIGN = Object.freeze({
	Methods: "methods",
	Value: "value",
	Inherit: "inherit",
});

/** `methods:<name>` — a member name (a property and a method are both members). */
const methodSign = (name) => `${SIGN.Methods}:${name}`;

/** `inherit:<name>` — a bare base name: shared heritage is a pair to compare. */
const inheritSign = (name) => `${SIGN.Inherit}:${name}`;

/** `value:<path>=<leaf>` — one primitive leaf of a value tree, by its path. */
const valueSign = (path, leaf) => `${SIGN.Value}:${path}=${leaf}`;

// What a group of duplicates may be told to do with itself. A group with a
// canonical member keeps it (the others duplicate it); a group without one is
// extracted into an entity of its own. Not a severity: a suggestion.
const GROUP_SUGGESTION = Object.freeze(["extract", "keep"] as const);

/** One of `GROUP_SUGGESTION`: what the report tells a group to do. */
type GroupSuggestion = (typeof GROUP_SUGGESTION)[number];

// ═══ 2. Seriousness tiers (two severities, two cuts) ════════════════════════
// The TIER IS the ESLint severity word, and it carries NOTHING about what the
// finding is: the owner's rule is that seriousness is decided by the user's
// thresholds alone, and the KIND (duplicate / group / partial) by the geometry
// of the two shapes. So there are exactly two cuts:
//   error → severity error (confidence at or above the user's error threshold),
//   warn  → severity warn  (confidence at or above the user's warn threshold).
// Below the warn cut a pair is not a finding at all; there is no third tier.
const TIER = Object.freeze({
	Error: "error",
	Warn: "warn",
});

const TIER_ORDER = Object.freeze([TIER.Error, TIER.Warn]);

// The config dictionary: what each `thresholds` key means. Unknown or old keys
// are rejected against THIS table (an old `extract` key is rejected, not read).
const THRESHOLD_KEY_MEANINGS = Object.freeze({
	[TIER.Error]: "minimum confidence for an ERROR finding — a duplicate or a partial the owner must fix (severity 2)",
	[TIER.Warn]: "minimum confidence for a WARNING finding — the same kinds, below the error cut (severity 1)",
});

// ═══ 3. Kinds of finding ════════════════════════════════════════════════════
// Two KINDS, both decided by GEOMETRY, never by the score: `duplicate` when the
// property-name sets are equal (or one contains the other with every shared
// property of the same type) and the values do not disagree; `duplicatedPart`
// otherwise. `Partial` is the same WORD as `duplicatedPart` under the older
// spelling the report layer still reads; nothing else is produced.
const KIND = Object.freeze({
	Duplicate: "duplicate",
	DuplicatedPart: "duplicatedPart",
	Partial: "duplicatedPart",
	// Read-only spellings of old catalogs the report layer still renders.
	Extract: "extract",
	Inclusion: "inclusion",
	Alias: "alias",
	Dropped: "dropped",
});

const KIND_LIST = Object.freeze([KIND.Duplicate, KIND.DuplicatedPart]);

// ═══ 3a. The page's three kinds ═════════════════════════════════════════════
// The report page asks one question — WHAT DO I DO WITH THIS — and answers it
// with three words: the shape is copied (`duplicate`), one shape is reinvented
// by several entities (`group`), or a shape is a fragment of a bigger one
// (`partial`).
const PAGE_KIND = Object.freeze({
	Duplicate: "duplicate",
	Group: "groupOfDuplicates",
	Partial: "duplicatedPart",
});

const PAGE_KIND_LIST = Object.freeze([PAGE_KIND.Duplicate, PAGE_KIND.Group, PAGE_KIND.Partial]);

/** An engine KIND → the page's kind, or null when the page never shows it. */
const pageKindOf = (kind) => {
	if (kind === KIND.Duplicate) return PAGE_KIND.Duplicate;
	if (kind === KIND.Partial || kind === KIND.Extract || kind === KIND.Inclusion) return PAGE_KIND.Partial;

	return null;
};

// ═══ 3b. Severity of each finding KIND ══════════════════════════════════════
// A KIND says WHAT the finding is; SEVERITY says HOW LOUD. Both new kinds are
// reportable; the legacy spellings are OFF (nothing produces them any more).
const KIND_SEVERITY = Object.freeze({
	[KIND.Duplicate]: TIER.Error,
	[KIND.DuplicatedPart]: TIER.Error,
	[KIND.Inclusion]: TIER.Error,
	[KIND.Extract]: "off",
	[KIND.Alias]: "off",
	[KIND.Dropped]: "off",
});

/** The ESLint severity ("error" / "warn" / "off") of a finding kind. */
const severityOf = (kind) => KIND_SEVERITY[kind] ?? TIER.Warn;

// ═══ 3c. One pair, one verdict ══════════════════════════════════════════════
// Owner's rule: a PAIR gets exactly ONE verdict, and the per-kind totals
// therefore never count a pair twice. The ladder is now just the seriousness
// ladder — the KIND comes from geometry and never competes with it.
const VERDICT_PRIORITY = Object.freeze([TIER.Error, TIER.Warn]);

/** Position of a tier in the verdict ladder (-1 when it is not a verdict). */
const verdictRank = (tier) => VERDICT_PRIORITY.indexOf(tier);

// ═══ 3d. Severity of a VERDICT tier ════════════════════════════════════════
// The one map both the ESLint rule and the CLI read, derived from
// KIND_SEVERITY so "extract is an error" is stated exactly once: an extract
// verdict is a TYPE ERROR in the CLI report too (it counts as an error, fails
// `--check` and is rendered as an error), so the tool never disagrees with
// itself about how loud a verdict is.
const TIER_SEVERITY = Object.freeze({
	[TIER.Error]: TIER.Error,
	[TIER.Warn]: TIER.Warn,
	alias: KIND_SEVERITY[KIND.Alias],
});

/** The ESLint severity ("error" / "warn" / "off") of a verdict tier. */
const severityOfTier = (tier) => TIER_SEVERITY[tier] ?? TIER.Warn;

// ═══ 4. Sentence codes — the only source of any verdict/message ═════════════
const CODE = Object.freeze({
	Duplicate: "duplicate",
	// The two verdicts the tool has: `duplicate` and `duplicatedPart`. `Partial`
	// and `Extract` stay as the READ-ONLY spellings of old catalogs.
	DuplicatedPart: "duplicatedPart",
	// A group of duplicates is ONE finding: this is its message id.
	GroupOfDuplicates: "groupOfDuplicates",
	Partial: "partial",
	Extract: "extract",
	Inclusion: "inclusion",
	Alias: "alias",
	FilteredOut: "filteredOut",
	Confidence: "confidence",
	Headline: "headline",

	// Messages that are not about a finding: the run's own words.
	OptionValue: "optionValue",
	OptionInvalid: "optionInvalid",
	UnknownArgument: "unknownArgument",
	ConfigUnreadable: "configUnreadable",
	ParseFailed: "parseFailed",
	NoticeDetail: "noticeDetail",
	CatalogWriteFailed: "catalogWriteFailed",
	Crash: "crash",
});

// ═══ 4a. The words a pair carries when a shared usage was removed ══════════
// Two entities that only USE the same imported declaration are not copies of it.
// When a verdict was compared without such a declaration, the report says so
// once, with the SAME words in the terminal sentence and on the page.
const EXCLUDED_USAGE = Object.freeze({
	/** The page line, before the declaration names. */
	Page: "Compared without shared usage: ",
	/** The tail a verdict sentence carries after its category scores. */
	Sentence: " — compared without shared usage: ",
});

// The tool's own name: the first word of a sentence the tool prints, and the tail
// of the rule id ESLint reports under. cu and uu copy every text that names it,
// so a text never bakes a package name into a path — it takes this as an argument.
const TOOL = "entities-uniqueness";
// The one prefix every warning carries, so a line on stderr is attributable.
const WARN_PREFIX = `[${TOOL}] `;

// The ESLint plugin namespace: the part of a rule id before the slash.
const PLUGIN = "md-code-entities";

// The rule id: the plugin namespace and the rule name.
const RULE_ID = `${PLUGIN}/${TOOL}`;

// The report bundle: its FILE NAME is an option (`bundleFile`); the folders around
// it are this package's own layout, so they are spelled here once and joined in
// `report/user-report/build/bundle.ts`.
const BUNDLE_LAYOUT = Object.freeze({
	dist: "dist",
	report: "report",
	userReport: "user-report",
	build: "build",
	source: "src",
});

/** The script that compiles that bundle: the sentence a missing bundle prints names it. */
const BUNDLE_BUILD_SCRIPT = "scripts/build-report-bundle.mjs";

/** The shape of what the index stores. Bump it whenever a stored record gains or loses a field. */
const RECORD_VERSION = 4;

/** Which `:`-separated field of a stored fingerprint names the record version:
 *  `fingerprintOf` writes `<version>:<record>:<digest>`, so an index can be asked
 *  whether its facts were written under the record shape this build parses. */
const RECORD_VERSION_FIELD = 1;

/** The record version a stored fingerprint names, or null when it names none (an
 *  index written before the fingerprint carried one). Anything but the current
 *  `RECORD_VERSION` means every stored fact came from another record shape. */
const recordVersionOf = (fingerprint: string | null): string | null => {
	const field = fingerprint === null ? undefined : fingerprint.split(":")[RECORD_VERSION_FIELD];

	return typeof field === "string" && field.length > 0 ? field : null;
};

/** The schema version of the import graph; see `IMPORTS_DDL` in `index/store.ts`. */
const IMPORTS_VERSION = 1;

// The width of every hash this tool writes (a per-row fingerprint and the tool
// fingerprint alike). A storage decision of THIS tool, handed to
// `@md-code/utils/hash` and `@md-code/utils/hash/node` as an argument.
const HASH_CHARS = 16;

// The suffixes the tool's OWN build output is hashed by (see `index/worker.ts`):
// a statement about what `tsc` and the report bundler emit into `dist`, never
// about the linted project's files.
const DIST_EXTENSIONS: readonly string[] = Object.freeze([".js", ".json"]);

// ═══ 4b. The profiler's table and the CLI's entry script ════════════════════
// The entry script this package treats as "the CLI" (a rule may block its own
// thread only there).
const ESLINT_SCRIPT = "eslint.js";


// The columns of the profile table, their alignment and the total row's label:
// the words of THIS report, handed to the shared profiler at render time.
const PROFILE_TABLE = Object.freeze({
	headers: ["phase", "files", "MB read", "time", "heap peak", "rows"] as const,
	align: ["left", "right", "right", "right", "right", "right"] as const,
	totalLabel: "total",
});

// ═══ 5. Sides of a comparison ═══════════════════════════════════════════════
// Entities compares all pairs symmetrically; the two sides are just A and B.
const SIDE = Object.freeze({
	A: "a",
	B: "b",
});

// ═══ 6. Per-row annotation state (the diff gutter) ══════════════════════════
const MARK = Object.freeze({
	Same: "same",
	Differs: "differs",
});

// ═══ 7. Diff row types ══════════════════════════════════════════════════════
const ROW = Object.freeze({
	Equal: "equal",
	Change: "change",
	Add: "add",
	Remove: "remove",
	Fold: "fold",
});

// ═══ 8. Diff, code reading and overview limits ══════════════════════════════
const DIFF_CONTEXT = 3; // unchanged lines kept around a change before folding
const MAX_WORD_TOKENS = 400; // above this a changed line is not word-diffed

// How a source line is cut into comparable words (identifiers, runs of space, and
// single punctuation marks) — the word diff highlights inside a changed line.
// NOT frozen: a global regex carries `lastIndex`, so freezing it breaks `match`.
const WORD_TOKEN_RE = /[\w$]+|\s+|[^\w$\s]/g;

// ═══ 9. Actions a repair can carry ══════════════════════════════════════════
const ACTION = Object.freeze({
	UseShared: "use-shared",
	ExtractType: "extract-type",
	MergeEntities: "merge-entities",
	None: "none",
});

// ═══ 10. Tone of a "why" line ═══════════════════════════════════════════════
const TONE = Object.freeze({
	Agree: "agree",
	Disagree: "disagree",
	Veto: "veto",
	Off: "off",
});

// ═══ 11. The index's own words ═════════════════════════════════════════════
// The index is a small state machine. `meta.state` holds one of these words and
// nothing else; anything a reader cannot recognize is COLD — an index that has
// never been built, so there is nothing to answer from.
const INDEX_STATES = ["building", "ready", "failed"] as const;
/** What `meta.state` may hold. Anything else is STATE_COLD (no usable index). */
type IndexState = (typeof INDEX_STATES)[number];
/** What `ensure()` answers: a stored state, or cold when there is no row. */
type EnsureState = IndexState;
const STATE_COLD = "cold";

const [STATE_BUILDING, STATE_READY, STATE_FAILED] = INDEX_STATES;

/** The same words, addressable by name, so no file repeats the literals. */
const STATE = Object.freeze({
	Building: STATE_BUILDING,
	Ready: STATE_READY,
	Failed: STATE_FAILED,
	Cold: STATE_COLD,
} as const);

/** Is this word one `meta.state` may hold? Everything else is COLD. */
const isIndexState = (value: string): value is IndexState => INDEX_STATES.includes(value as IndexState);

export { SIGNAL, MEMBER_NOISE, SIGN, GROUP_SUGGESTION, methodSign, inheritSign, valueSign, SIGNAL_ORDER, CATEGORY, EVIDENCE_STATE, RULE, CATEGORY_RULES, VOCABULARY, TIER, TIER_ORDER, THRESHOLD_KEY_MEANINGS, KIND, KIND_LIST, PAGE_KIND, PAGE_KIND_LIST, pageKindOf, KIND_SEVERITY, severityOf, VERDICT_PRIORITY, verdictRank, TIER_SEVERITY, severityOfTier, CODE, EXCLUDED_USAGE, TOOL, PLUGIN, WARN_PREFIX, RULE_ID, BUNDLE_LAYOUT, BUNDLE_BUILD_SCRIPT, RECORD_VERSION, RECORD_VERSION_FIELD, recordVersionOf, IMPORTS_VERSION, HASH_CHARS, DIST_EXTENSIONS, ESLINT_SCRIPT, PROFILE_TABLE, SIDE, MARK, ROW, DIFF_CONTEXT, MAX_WORD_TOKENS, WORD_TOKEN_RE, ACTION, TONE, INDEX_STATES, STATE_COLD, STATE, isIndexState };
export type { GroupSuggestion, IndexState, EnsureState };
