// This report's own vocabulary, in one place: which counters the summary strip
// shows, which status key paints a kind, how a pair's modes are named and what
// the explanatory paragraphs say.
//
// The sections draw the screens; every word and every tone below belongs to the
// report. A tone is a KEY of the report zone's status map (README §3.4), never a
// colour — the payload still carries the hex the terminal report prints, and the
// page does not read it.

import { Stat } from "@md-code/components/stat";
import { PAGE_KIND } from "@md-code/entities-uniqueness/constants";
import { SIGNALS } from "@md-code/entities-uniqueness/report/errorTypes/vocabulary/labels";
import { Tone } from "@md-code/sections/report";
import type { PairMode, ReportData, ReportMeta } from "@md-code/sections/report";
import { fixed } from "@md-code/utils/format";
import React from "react";

/** The status key of a vocabulary word the report zone does not name itself. */
const STATUS_OF: Readonly<Record<string, string>> = {
	// The comparison groups.
	properties: "accent",
	methods: "amber",
	signature: "violet",
	values: "teal",
	inheritance: "gold",
	// The page's three kinds: a copy, several copies of one shape, a fragment.
	[PAGE_KIND.Duplicate]: "danger",
	[PAGE_KIND.Group]: "violet",
	[PAGE_KIND.Partial]: "teal",
	// Severities.
	error: "danger",
	warning: "warn",
	off: "grey",
	accent: "accent",
};

/** A finding kind, a severity or a signal key → a key of the report's status map. */
export const statusOf = (key: string): string | undefined => STATUS_OF[key] ?? key;

/** The summary's kind tiles: one per page kind, counted from the findings. */
export const PAGE_KIND_TILES: readonly { key: string; label: string }[] = [
	{ key: PAGE_KIND.Duplicate, label: "Duplicates" },
	{ key: PAGE_KIND.Group, label: "Groups" },
	{ key: PAGE_KIND.Partial, label: "Partials" },
];

/** The pair screen's modes: one per comparison group the run scored. */
export const MODES: readonly PairMode[] = SIGNALS.map((signal) => ({
	key: signal.key,
	label: signal.label,
	what: signal.what,
	status: statusOf(signal.key),
}));

/** "1 entity" / "3 entities" — the count the report is about. */
const entities = (count: number): string => `${count} ${count === 1 ? "entity" : "entities"}`;

/** How many rows say this kind — the counters and the tiles read the same list. */
const countOf = (data: ReportData, kind: string): number => data.findings.filter((f) => f.kind === kind).length;
const tierCount = (data: ReportData, tier: string): number => data.findings.filter((f) => f.tier === tier).length;

/** The counters across the top of the summary, in this report's own order. */
export const statsOf = (data: ReportData): React.ReactNode => (
	<>
		<Stat data-testid="counter-findings" data-value={data.findings.length} label="Findings" value={data.findings.length} />
		<Stat
			data-testid="counter-duplicates"
			data-value={countOf(data, PAGE_KIND.Duplicate)}
			data-kind={PAGE_KIND.Duplicate}
			data-tier="error"
			label="Duplicates"
			value={countOf(data, PAGE_KIND.Duplicate)}
			$status="danger"
		/>
		<Stat
			data-testid="counter-groups"
			data-value={countOf(data, PAGE_KIND.Group)}
			data-kind={PAGE_KIND.Group}
			label="Groups"
			value={countOf(data, PAGE_KIND.Group)}
			$status="violet"
		/>
		<Stat
			data-testid="counter-partials"
			data-value={countOf(data, PAGE_KIND.Partial)}
			data-kind={PAGE_KIND.Partial}
			label="Partials"
			value={countOf(data, PAGE_KIND.Partial)}
			$status="teal"
		/>
		<Stat
			data-testid="counter-errors"
			data-value={tierCount(data, "error")}
			data-tier="error"
			label="Errors"
			value={tierCount(data, "error")}
			$status="danger"
		/>
		<Stat
			data-testid="counter-warnings"
			data-value={tierCount(data, "warning")}
			data-tier="warning"
			label="Warnings"
			value={tierCount(data, "warning")}
			$status="warn"
		/>
		<Stat data-testid="counter-diff" data-value={data.pairs.length} label="Diffs" value={data.pairs.length} $status="violet" />
	</>
);

/** What was compared, and against what: the paragraph under the kind tiles. */
export const comparedNote = (meta: ReportMeta): React.ReactNode => (
	<>
		Compared {entities(meta.entityCount ?? 0)} across {meta.filesScanned} file(s).
		{meta.catalogPath ? ` Catalog: ${meta.catalogPath}.` : " No catalog — only live pairs were compared."}
	</>
);

/** The two cuts a pair crosses, and what happens without evidence. */
export const verdictNote = (data: ReportData): React.ReactNode => {
	const thresholds = data.decisions?.thresholds;
	const at = (key: string): string => fixed(thresholds?.[key] ?? Number.NaN);

	return (
		<>
			The kind comes from the shapes, not from the number: two files with the same members are a{" "}
			<Tone $status="danger">duplicate</Tone>, one side&apos;s members sitting inside a larger shape are a{" "}
			<Tone $status="accent">partial</Tone>, and 3+ full duplicates of one shape are a{" "}
			<Tone $status="violet">group</Tone>. The confidence only sets how loudly it is reported: at or above{" "}
			{at("error")} it is an error, at or above {at("warn")} a warning, and below {at("warn")} it is not a finding at
			all. A signal with no evidence for the pair has its weight redistributed; every signal&apos;s share is named under
			the diff.
		</>
	);
};

/** The legend under the page: the two comparison tones, then one line per signal. */
export const legendOf = (
	data: ReportData,
): readonly { key: string; label: React.ReactNode; status?: string; title?: string }[] => [
	{ key: "same", label: "this group sees the two rows as the same", status: "same" },
	{ key: "differs", label: "this group sees them as different", status: "differs" },
	...(data.signals ?? []).map((signal) => ({
		key: signal.key,
		label: signal.label,
		status: statusOf(signal.key),
		title: signal.what ?? undefined,
	})),
];
