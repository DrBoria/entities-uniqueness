"use strict";

// The words the report uses for the four comparison groups. A signal is named
// once here and read back by the HTML page, so "methods 1.00" in the picture
// and the orange bar in the legend are the same thing. The colour is the ONE
// colour of that signal everywhere.
//
// The signal keys are the new engine's EU categories (config/schema.ts); the
// labels, colours and descriptions are the restored report vocabulary.

const SIGNALS = [
	{
		key: "methods",
		label: "Methods",
		short: "methods",
		color: "#f0a35e",
		what: "the set of method names",
	},
	{
		key: "signature",
		label: "Signature",
		short: "sig",
		color: "#b48ef0",
		what: "the entity name and the method parameters / return types",
	},
	{
		key: "values",
		label: "Values",
		short: "vals",
		color: "#56c8a8",
		what: "the values the entity stands for, deep-compared (a renamed copy)",
	},
	{
		key: "inheritance",
		label: "Inheritance",
		short: "inh",
		color: "#ffd166",
		what: "the shared extends / implements bases, and aliases",
	},
];

const SIGNAL_KEYS = SIGNALS.map((s) => s.key);

const signalOf = (key: string) => SIGNALS.find((s) => s.key === key) ?? SIGNALS[0];

const signalColor = (key: string) => signalOf(key).color;

/** The finding kinds of the engine. */
const KIND = Object.freeze({
	Duplicate: "duplicate",
	DuplicatedPart: "duplicatedPart",
	Partial: "duplicatedPart",
	Missing: "missing",
	Dropped: "dropped",
});

const KIND_LIST = Object.freeze([KIND.Duplicate, KIND.DuplicatedPart]);

/** The page's three kinds. */
const PAGE_KIND = Object.freeze({
	Duplicate: "duplicate",
	Group: "groupOfDuplicates",
	Partial: "duplicatedPart",
});

const PAGE_KIND_LIST = Object.freeze([PAGE_KIND.Duplicate, PAGE_KIND.Group, PAGE_KIND.Partial]);

/** The one severity a finding has. */
const TIER = Object.freeze({ Error: "error" });

/** The severity of a finding kind (the page's display vocabulary only). */
const severityOf = (key: string): string =>
	key === KIND.Duplicate || key === KIND.DuplicatedPart || key === PAGE_KIND.Group ? TIER.Error : "off";

// What each KIND of match IS. KIND and SEVERITY are two axes: the KIND chip
// names what the match is; a small SEVERITY badge sits beside it (see
// SEVERITY_BADGE).
const KINDS: Readonly<Record<string, { label: string; color: string; action: string }>> = {
	[KIND.DuplicatedPart]: { label: "Partial", color: "#56c8a8", action: "extract a shared type" },
	[KIND.Duplicate]: { label: "Duplicate", color: "#6ea8fe", action: "reuse the canonical" },
	[PAGE_KIND.Group]: { label: "Group of duplicates", color: "#b48ef0", action: "extract a shared type" },
	[KIND.Dropped]: { label: "Filtered out", color: "#6b7788", action: "none — a filter explained it away" },
	unreadable: { label: "Not read", color: "#6b7788", action: "nothing — the file was skipped" },
};

const KIND_CHIPS = Object.freeze(KIND_LIST.filter((k) => k !== KIND.Duplicate));

// SEVERITY is the separate axis: a finding carries the one severity `error`
// (`DecisionSeverity`), and `off` is "no severity" for a kind that is not a
// finding. It is a small badge next to the KIND word, never a replacement.
const SEVERITY_BADGE: Readonly<Record<string, { label: string; color: string }>> = Object.freeze({
	error: { label: "Error", color: "#ff6b6b" },
	off: { label: "", color: "#6b7788" },
});

const severityBadge = (severity: string) => SEVERITY_BADGE[severity] ?? SEVERITY_BADGE.off;

const kindOf = (key: string) => KINDS[key] ?? { label: "", color: "", action: "" };

// The colour a kind chip is painted with. A chip-less kind (`duplicate`)
// falls back to the one severity colour; a kind that is not a finding reads
// `off`.
const chipColorOf = (key: string) => kindOf(key).color || severityBadge(severityOf(key)).color;

const KIND_TILES = Object.freeze([
	{ key: KIND.DuplicatedPart, label: "Partials" },
	{ key: PAGE_KIND.Group, label: "Groups of duplicates" },
	{ key: KIND.Dropped, label: "Filtered out" },
]);

const TIER_LABEL: Readonly<Record<string, string>> = {
	[TIER.Error]: "Errors (score ≥ error threshold)",
	none: "Below every threshold",
};

// The words the verdict panel prints for the scoring model: a category and a
// rule id in the engine, a human caption on the page.
const CATEGORY_LABEL: Readonly<Record<string, string>> = Object.freeze({
	methods: "Methods",
	signature: "Signature",
	values: "Values",
	inheritance: "Inheritance",
});

/** The matcher rules of the new engine, with their reader-facing labels. */
const RULE_LABEL: Readonly<Record<string, string>> = Object.freeze({
	member: "Member",
	name: "Name",
	memberType: "Member type",
	returnType: "Return type",
	ancestor: "Ancestor",
	leaf: "Value leaf",
	setMember: "Set member",
});

/** The rules each comparison category holds, in reading order. */
const CATEGORY_RULES: Readonly<Record<string, readonly string[]>> = Object.freeze({
	methods: ["member"],
	signature: ["name", "memberType", "returnType"],
	inheritance: ["ancestor"],
	values: ["leaf", "setMember"],
});

/** A rule id → the caption the verdict panel prints for it. */
const ruleLabel = (id: string): string => {
	const known = RULE_LABEL[id];
	if (known !== undefined) return known;
	const last = id.slice(id.lastIndexOf(".") + 1);
	const knownLast = RULE_LABEL[last];
	if (knownLast !== undefined) return knownLast;
	const words = last.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();

	return words.length === 0 ? id : words.charAt(0).toUpperCase() + words.slice(1);
};

export {
	SIGNALS,
	SIGNAL_KEYS,
	signalOf,
	signalColor,
	KIND,
	KIND_LIST,
	PAGE_KIND,
	PAGE_KIND_LIST,
	TIER,
	severityOf,
	KINDS,
	kindOf,
	chipColorOf,
	KIND_CHIPS,
	SEVERITY_BADGE,
	severityBadge,
	KIND_TILES,
	TIER_LABEL,
	CATEGORY_LABEL,
	RULE_LABEL,
	CATEGORY_RULES,
	ruleLabel,
};
