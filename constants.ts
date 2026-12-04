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

// The signals that share the identity budget. `name` is deliberately absent:
// it is added on top, so a shape is never judged by its label alone.
const IDENTITY_SIGNALS = Object.freeze([
	SIGNAL.Properties,
	SIGNAL.Methods,
	SIGNAL.Signature,
	SIGNAL.Values,
	SIGNAL.Inheritance,
]);

const SIGNAL_ORDER = Object.freeze([
	SIGNAL.Properties,
	SIGNAL.Methods,
	SIGNAL.Signature,
	SIGNAL.Values,
	SIGNAL.Inheritance,
]);

// The member sets the KIND is read from. `signature` is absent on purpose: it
// grades the TYPES of matched methods, not a set of members, so it can never say
// "these two sides are the same set". `values` is the set of literal values, not
// the value tree. Heritage is `extends` / `implements` flat.
const GEOMETRY_SIGNAL = Object.freeze({
	Properties: "properties",
	Methods: "methods",
	Values: "values",
	Heritage: "heritage",
});

const GEOMETRY_SIGNALS = Object.freeze([
	GEOMETRY_SIGNAL.Properties,
	GEOMETRY_SIGNAL.Methods,
	GEOMETRY_SIGNAL.Values,
	GEOMETRY_SIGNAL.Heritage,
]);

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

// A GROUP is three or more files that fully duplicate each other (three files
// make three pairs). A two-member component is just the duplicate pair it
// already is, so it is never shown as a group.
const GROUP_MIN_MEMBERS = 3;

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
// `duplicate` and `partial` are the two KINDS a pair can have, and they are
// decided by GEOMETRY, never by confidence: `duplicate` when the compared sets
// are equal on both sides, `partial` when one side's set is a strict subset of
// the other's. `extract` stays as the word old catalogs were written with (a
// page still has to read it); nothing produces it now.
const KIND = Object.freeze({
	Duplicate: "duplicate",
	Partial: "partial",
	Extract: "extract",
	Inclusion: "inclusion",
	Alias: "alias",
	Dropped: "dropped",
});

const KIND_LIST = Object.freeze([
	KIND.Duplicate,
	KIND.Partial,
	KIND.Inclusion,
	KIND.Alias,
	KIND.Dropped,
]);

// ═══ 3a. The page's three kinds ═════════════════════════════════════════════
// The report page asks one question — WHAT DO I DO WITH THIS — and answers it
// with three words: the shape is copied (`duplicate`), one shape is reinvented
// by several entities (`group`), or a shape is a fragment of a bigger one
// (`partial`). The engine's KIND vocabulary above stays as it is (a CLI needs to
// say "alias" and "filtered out"); the page folds it into the three rows.
const PAGE_KIND = Object.freeze({
	Duplicate: "duplicate",
	Group: "group",
	Partial: "partial",
});

const PAGE_KIND_LIST = Object.freeze([PAGE_KIND.Duplicate, PAGE_KIND.Group, PAGE_KIND.Partial]);

/** An engine KIND → the page's kind, or null when the page never shows it. */
const pageKindOf = (kind) => {
	if (kind === KIND.Duplicate) return PAGE_KIND.Duplicate;
	if (kind === KIND.Partial || kind === KIND.Extract || kind === KIND.Inclusion) return PAGE_KIND.Partial;

	return null;
};

// ═══ 3b. Severity of each finding KIND ══════════════════════════════════════
// A KIND says WHAT the finding is; SEVERITY says HOW LOUD. The KIND no longer
// implies the severity (a duplicate can be a warning, a partial an error — the
// user's thresholds decide); this map only says which kinds are reportable at
// all. An alias is reuse, not duplication, so it is OFF; a dropped pair is OFF.
const KIND_SEVERITY = Object.freeze({
	[KIND.Duplicate]: TIER.Error,
	[KIND.Partial]: TIER.Error,
	[KIND.Inclusion]: TIER.Error,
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
	// The two verdicts the tool has: `duplicate` and `partial`. `Extract` stays as
	// the READ-ONLY spelling of old catalogs — it renders the partial sentence,
	// and nothing produces it any more.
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

// The files the tool writes: the index it answers from, the compact catalog, and the
// import graph of the same directory — a second file whose shape four tools share.
const INDEX_FILE = "entities.sqlite";
const CATALOG_FILE = "entities-catalog.json";
const IMPORTS_FILE = "imports.sqlite";

// Where the index lives: a cache folder inside the linted project, so a repo never
// tracks it and a clean checkout builds it on the first lint.
const INDEX_DIR = `node_modules/.cache/md-code/${TOOL}`;

// Where the catalog and the page go: one folder at the project root.
const REPORTS_DIR = "reports";
/** The schema version of `imports.sqlite`; see `IMPORTS_DDL` in `index/store.ts`. */
const IMPORTS_VERSION = 1;

// The width of every hash this tool writes (a per-row fingerprint and the tool
// fingerprint alike), and the folders the code hash of the tool's own build
// never descends into. Both are storage decisions of THIS tool and are handed to
// `@md-code/utils/hash` and `@md-code/utils/hash/node` as arguments.
const HASH_CHARS = 16;
const CODE_SKIP_DIRS: readonly string[] = Object.freeze(["node_modules", "dist", "build", "out", "coverage"]);

// ═══ 4b. The lint scope and the profiler's table ════════════════════════════
// The entry script this package treats as "the CLI" (a rule may block its own
// thread only there), the probe file the ignore question is asked about, and the
// `files` pattern that matches every path — the floor that turns "no config"
// into "an ignore pattern matched". All three are read by `corpus.ts`.
const ESLINT_SCRIPT = "eslint.js";
const PROBE_FILE = "probe.ts";
const ANY_PATH = "**";

// The folders ESLint itself never lints — the scope walk skips them by name,
// before any config call — and the file suffix list that keeps every file the
// walk meets (an empty suffix matches every name). Read by `corpus.ts`.
const SCOPE_SKIP_DIRS: readonly string[] = Object.freeze(["node_modules", ".git"]);
const SCOPE_FILE_SUFFIXES: readonly string[] = Object.freeze([""]);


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

export { SIGNAL, IDENTITY_SIGNALS, MEMBER_NOISE, SIGN, GROUP_SUGGESTION, GROUP_MIN_MEMBERS, methodSign, inheritSign, valueSign, SIGNAL_ORDER, GEOMETRY_SIGNAL, GEOMETRY_SIGNALS, TIER, TIER_ORDER, THRESHOLD_KEY_MEANINGS, KIND, KIND_LIST, PAGE_KIND, PAGE_KIND_LIST, pageKindOf, KIND_SEVERITY, severityOf, VERDICT_PRIORITY, verdictRank, TIER_SEVERITY, severityOfTier, CODE, TOOL, PLUGIN, WARN_PREFIX, RULE_ID, INDEX_FILE, CATALOG_FILE, IMPORTS_FILE, INDEX_DIR, REPORTS_DIR, IMPORTS_VERSION, HASH_CHARS, CODE_SKIP_DIRS, ESLINT_SCRIPT, PROBE_FILE, ANY_PATH, PROFILE_TABLE, SIDE, MARK, ROW, DIFF_CONTEXT, MAX_WORD_TOKENS, WORD_TOKEN_RE, ACTION, TONE, INDEX_STATES, STATE_COLD, STATE, isIndexState, SCOPE_FILE_SUFFIXES, SCOPE_SKIP_DIRS };
export type { GroupSuggestion, IndexState, EnsureState };
