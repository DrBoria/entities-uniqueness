"use strict";

import { SIGNAL, KIND, KIND_LIST, TIER, severityOf } from "@md-code/entities-uniqueness/constants";

// The words the report uses for the five comparison groups. A signal is named
// once here and read back by the terminal report, the HTML page and the log, so
// "properties 1.00" in a message and the blue bar in the picture are the same
// thing. The colour is the ONE colour of that signal everywhere: legend, bar,
// highlighted row, evidence chip.
//
// There is no separate "Name" group: a name is part of a SIGNATURE, so the entity
// name is compared and shown inside the Signature group.

const SIGNALS = [
	{
		key: SIGNAL.Properties,
		label: "Properties",
		short: "props",
		color: "#6ea8fe",
		what: "the set of property names and their types",
	},
	{
		key: SIGNAL.Methods,
		label: "Methods",
		short: "methods",
		color: "#f0a35e",
		what: "the set of method names",
	},
	{
		key: SIGNAL.Signature,
		label: "Signature",
		short: "sig",
		color: "#b48ef0",
		what: "the entity name and the method parameters / return types",
	},
	{
		key: SIGNAL.Values,
		label: "Values",
		short: "vals",
		color: "#56c8a8",
		what: "the values the entity stands for, deep-compared (a renamed copy)",
	},
	{
		key: SIGNAL.Inheritance,
		label: "Inheritance",
		short: "inh",
		color: "#ffd166",
		what: "the shared extends / implements bases, and aliases",
	},
];

const SIGNAL_KEYS = SIGNALS.map((s) => s.key);

const signalOf = (key) => SIGNALS.find((s) => s.key === key) ?? SIGNALS[0];

const signalColor = (key) => signalOf(key).color;

// What each KIND of finding IS. KIND and SEVERITY are two axes: the KIND chip
// names what the finding is; a small SEVERITY badge sits beside it (see
// SEVERITY_BADGE). `duplicate` is the geometry of every pair verdict, so it
// carries no KIND chip — the severity badge already names its tier.
const KINDS = {
	[KIND.Partial]: { label: "Partial", color: "#56c8a8", action: "extract a shared type" },
	[KIND.Extract]: { label: "Partial", color: "#56c8a8", action: "extract a shared type" },
	[KIND.Inclusion]: { label: "Inclusion", color: "#b48ef0", action: "reuse the larger type" },
	[KIND.Alias]: { label: "Alias / inheritance", color: "#9aa7ff", action: "reuse the target — already shared" },
	[KIND.Dropped]: { label: "Filtered out", color: "#6b7788", action: "none — a filter explained it away" },
	unreadable: { label: "Not read", color: "#6b7788", action: "nothing — the file was skipped" },
};

// The finding kinds that still get a KIND chip, in the domain's order. Used by
// the kind filter and any place that enumerates chips; `duplicate`
// is intentionally absent (it is only ever the severity badge).
const KIND_CHIPS = Object.freeze(KIND_LIST.filter((k) => k !== KIND.Duplicate));

// SEVERITY is the separate axis (how loud). It is a small badge next to the KIND
// word, never a replacement for it. Only the ESLint console prints the raw
// severity word; the page uses these short badges.
const SEVERITY_BADGE = Object.freeze({
	error: { label: "Error", color: "#ff6b6b" },
	warn: { label: "Warn", color: "#fbbf24" },
	off: { label: "", color: "#6b7788" },
});

const severityBadge = (severity) => SEVERITY_BADGE[severity] ?? SEVERITY_BADGE.off;

const kindOf = (key) => KINDS[key] ?? { label: "", color: "", action: "" };

// The colour a kind chip is painted with. A chip-less kind (`duplicate`)
// falls back to its severity colour so the kind filter still reads as Error/Warn.
const chipColorOf = (key) => kindOf(key).color || severityBadge(severityOf(key)).color;

// The chip kinds as a COUNTABLE list for the summary tiles. `duplicate`
// is counted by the Errors / Warnings stats at the top instead, so it is not a
// tile here.
const KIND_TILES = Object.freeze([
	{ key: KIND.Partial, label: "Partials" },
	{ key: KIND.Inclusion, label: "Contained shapes" },
	{ key: KIND.Alias, label: "Aliases / inheritance" },
	{ key: KIND.Dropped, label: "Filtered out" },
]);

const TIER_LABEL = {
	[TIER.Error]: "Errors (score ≥ error threshold)",
	[TIER.Warn]: "Warnings (warn ≤ score < error)",
	none: "Below every threshold",
};

// The words the verdict panel prints for the scoring model: a category and a
// rule id in the engine, a human caption on the page.
const CATEGORY_LABEL: Readonly<Record<string, string>> = Object.freeze({
	properties: "Properties",
	methods: "Methods",
	signature: "Signature",
	values: "Values",
	inheritance: "Inheritance",
});

/** `structure.ifStatement` → `If statement`: the last id segment, worded. */
const ruleLabel = (id: string): string => {
	const last = id.slice(id.lastIndexOf(".") + 1);
	const words = last.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();

	return words.length === 0 ? id : words.charAt(0).toUpperCase() + words.slice(1);
};

export {
	SIGNALS,
	SIGNAL_KEYS,
	signalOf,
	signalColor,
	KINDS,
	kindOf,
	chipColorOf,
	KIND_CHIPS,
	SEVERITY_BADGE,
	severityBadge,
	KIND_TILES,
	TIER_LABEL,
	CATEGORY_LABEL,
	ruleLabel,
};
