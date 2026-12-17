"use strict";

// The ONE vocabulary of the entities report. Every word the tool says — a
// signal name, a verdict, a repair verb, a page kind — is written here once and
// read back by the console, the HTML page and the log, so "properties 1.00" in a
// message and the blue bar in the picture are the same thing.

// ═══ 0. The normalizer's identity ═══════════════════════════════════════════
// §1.3 field 2 and §5.4: `normalizer_id` and `normalizer_version` key a form in
// `normalized_forms`. The id is the product's normalizer slot; the version bumps
// when the normalizer's OUTPUT changes shape, not when its internals change.
const NORMALIZER_ID = 1;
// Version 2 removed the always-empty keys (`sourceFile`, `path`, `id`,
// `uses`, `constructors`) from the stored form of the normalizer's own extractors;
// the report refills
// Version 3 removed the same keys from the forms the framework readers add
// (`frameworks/`), which the normalizer calls.
// Version 4 removed the dead keys (`decorators`, `assertion`, `constValue`,
// `complexity`, `exported`) from every stored form, and dropped the machine path
// a resolved type prints into `properties[].type`.
const NORMALIZER_VERSION = 4;

// ═══ 1. The five comparison signals ═════════════════════════════════════════
// Entities are compared as OBJECTS/TYPES, not functions: the shape (properties),
// the behaviour (methods), the call signatures INCLUDING the entity name (a name
// is part of a signature), the VALUES the entity stands for, and the heritage
// (extends / implements / alias).
const SIGNAL = Object.freeze({
	Properties: "properties",
	Methods: "methods",
	Signature: "signature",
	Values: "values",
	Inheritance: "inheritance",
});

const SIGNAL_ORDER = Object.freeze([SIGNAL.Properties, SIGNAL.Methods, SIGNAL.Signature, SIGNAL.Values, SIGNAL.Inheritance]);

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
	PropertyName: "properties.propertyName",
	PropertyType: "properties.propertyType",
	MethodName: "methods.methodName",
	ParamType: "methods.paramType",
	ParamCount: "methods.paramCount",
	ReturnType: "methods.returnType",
	NameSpelling: "signature.nameSpelling",
	NameToken: "signature.nameToken",
	SetMember: "values.setMember",
	Leaf: "values.leaf",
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
const VOCABULARY = Object.freeze({ categories: Object.freeze(Object.values(CATEGORY)), rules: CATEGORY_RULES });

// Member names that describe the TYPE itself, not one of its members: `new` and
// `call` are what a class or a callable type may be called with, so two
// unrelated types "share" them. Never compared, never counted.
const MEMBER_NOISE = Object.freeze(["new", "call"]);

// ═══ 1b. Sign keys — the pair join's own vocabulary ═════════════════════════
// A sign row is (key, entity, count): one entity is indexed under each of its
// signs, and two entities sharing a sign are a pair to compare. The key spelling
// is a FORMAT, so it lives with the words, not with the numbers.
const SIGN = Object.freeze({ Methods: "methods", Value: "value", Inherit: "inherit" });

/** `methods:<name>` — a member name (a property and a method are both members). */
const methodSign = (name: string): string => `${SIGN.Methods}:${name}`;

/** `inherit:<name>` — a bare base name: shared heritage is a pair to compare. */
const inheritSign = (name: string): string => `${SIGN.Inherit}:${name}`;

/** `value:<path>=<leaf>` — one primitive leaf of a value tree, by its path. */
const valueSign = (path: string, leaf: string): string => `${SIGN.Value}:${path}=${leaf}`;

// What a group of duplicates may be told to do with itself.
const GROUP_SUGGESTION = Object.freeze(["extract", "keep"] as const);

/** One of `GROUP_SUGGESTION`: what the report tells a group to do. */
type GroupSuggestion = (typeof GROUP_SUGGESTION)[number];

// ═══ 2. Seriousness tiers ═══════════════════════════════════════════════════
// The TIER IS the ESLint severity word, and it carries NOTHING about what the
// match is: seriousness is decided by the user's threshold alone, and the KIND
// by the geometry of the two shapes.
const TIER = Object.freeze({ Error: "error", Warn: "warn" });

// ═══ 3. Kinds of match ══════════════════════════════════════════════════════
// Two KINDS, both decided by GEOMETRY, never by the score: `duplicate` when the
// property-name sets are equal (or one contains the other with every shared
// property of the same type) and the values do not disagree; `duplicatedPart`
// otherwise. `Partial` is the same WORD as `duplicatedPart` under the older
// spelling the report layer still reads.
const KIND = Object.freeze({
	Duplicate: "duplicate",
	DuplicatedPart: "duplicatedPart",
	Partial: "duplicatedPart",
	Extract: "extract",
	Inclusion: "inclusion",
	Alias: "alias",
	Dropped: "dropped",
});

const KIND_LIST = Object.freeze([KIND.Duplicate, KIND.DuplicatedPart]);

// ═══ 3a. The page's three kinds ═════════════════════════════════════════════
const PAGE_KIND = Object.freeze({ Duplicate: "duplicate", Group: "groupOfDuplicates", Partial: "duplicatedPart" });

const PAGE_KIND_LIST = Object.freeze([PAGE_KIND.Duplicate, PAGE_KIND.Group, PAGE_KIND.Partial]);

/** An engine KIND → the page's kind, or null when the page never shows it. */
const pageKindOf = (kind: string): string | null => {
	if (kind === KIND.Duplicate) return PAGE_KIND.Duplicate;
	if (kind === KIND.Partial || kind === KIND.Extract || kind === KIND.Inclusion) return PAGE_KIND.Partial;

	return null;
};

// ═══ 3b. Severity of each KIND ══════════════════════════════════════════════
// A KIND says WHAT the match is; SEVERITY says HOW LOUD. Both new kinds are
// reportable; the legacy spellings are OFF (nothing produces them any more).
const KIND_SEVERITY: Readonly<Record<string, string>> = Object.freeze({
	[KIND.Duplicate]: TIER.Error,
	[KIND.DuplicatedPart]: TIER.Error,
	[KIND.Inclusion]: TIER.Error,
	[KIND.Extract]: "off",
	[KIND.Alias]: "off",
	[KIND.Dropped]: "off",
});

/** The ESLint severity ("error" / "warn" / "off") of a match kind. */
const severityOf = (kind: string): string => KIND_SEVERITY[kind] ?? TIER.Warn;

// ═══ 4. Sentence codes — the only source of any verdict/message ═════════════
const CODE = Object.freeze({
	Duplicate: "duplicate",
	DuplicatedPart: "duplicatedPart",
	// A group of duplicates is ONE match: this is its message id.
	GroupOfDuplicates: "groupOfDuplicates",
	Partial: "partial",
	Extract: "extract",
	Inclusion: "inclusion",
	Alias: "alias",
	FilteredOut: "filteredOut",
	Confidence: "confidence",
	Headline: "headline",

	// Messages that are not about a match: the run's own words.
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
// once, with the SAME words in the console sentence and on the page.
const EXCLUDED_USAGE = Object.freeze({
	/** The page line, before the declaration names. */
	Page: "Compared without shared usage: ",
	/** The tail a verdict sentence carries after its category scores. */
	Sentence: " — compared without shared usage: ",
});

// The tool's own name: the first word of a sentence the tool prints, and the tail
// of the rule id ESLint reports under.
const TOOL = "entities-uniqueness";

// The ESLint plugin namespace: the part of a rule id before the slash.
const PLUGIN = "md-code-entities";

// The full rule id ESLint reports under: `plugin/rule`.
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

// ═══ 5. Sides of a comparison ═══════════════════════════════════════════════
// Entities compares all pairs symmetrically; the two sides are just A and B.
const SIDE = Object.freeze({ A: "a", B: "b" });

// ═══ 6. Actions a repair can carry ══════════════════════════════════════════
const ACTION = Object.freeze({ UseShared: "use-shared", ExtractType: "extract-type", MergeEntities: "merge-entities", None: "none" });

// ═══ 7. Tone of a "why" line ════════════════════════════════════════════════
const TONE = Object.freeze({ Agree: "agree", Disagree: "disagree", Veto: "veto", Off: "off" });

export {
	ACTION,
	BUNDLE_BUILD_SCRIPT,
	BUNDLE_LAYOUT,
	CATEGORY,
	CATEGORY_RULES,
	CODE,
	EVIDENCE_STATE,
	EXCLUDED_USAGE,
	GROUP_SUGGESTION,
	inheritSign,
	KIND,
	KIND_LIST,
	KIND_SEVERITY,
	methodSign,
	MEMBER_NOISE,
	NORMALIZER_ID,
	NORMALIZER_VERSION,
	PAGE_KIND,
	PAGE_KIND_LIST,
	pageKindOf,
	PLUGIN,
	RULE,
	RULE_ID,
	SIGN,
	SIDE,
	SIGNAL,
	SIGNAL_ORDER,
	severityOf,
	TIER,
	TOOL,
	TONE,
	valueSign,
	VOCABULARY,
};
export type { GroupSuggestion };
