// This report's own vocabulary, in one place: the noun it counts, the three
// kinds of finding, the status key that paints a kind, how a pair's modes are
// named and what the compared paragraph says.
//
// The sections draw the screens; every word and every tone below belongs to the
// report. A tone is a KEY of the report zone's status map (README §3.4), never a
// colour — the payload still carries the hex the terminal report prints, and the
// page does not read it.

import { Stat } from "@md-code/components/stat";
import { PAGE_KIND } from "@md-code/entities-uniqueness/constants";
import { SIGNALS } from "@md-code/entities-uniqueness/report/errorTypes/vocabulary/labels";
import type { PairMode, ReportData, ReportMeta } from "@md-code/sections/report";
import React from "react";

/** What this report counts, in one word. */
export const NOUN = "entity";
export const NOUNS = "entities";

/** One group member as the page prints it: "1 entity" / "3 entities". */
export const memberWord = (count: number): string => `${count} ${count === 1 ? NOUN : NOUNS}`;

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

/** The pair screen's modes: one per comparison group the run scored. */
export const MODES: readonly PairMode[] = SIGNALS.map((signal) => ({
	key: signal.key,
	label: signal.label,
	what: signal.what,
	status: statusOf(signal.key),
}));

/** "1 entity" / "3 entities" — the count the report is about. */
const entities = (count: number): string => `${count} ${count === 1 ? NOUN : `${NOUN}ies`}`;

/** The one counter across the top of the summary: the findings the run produced. */
export const statsOf = (data: ReportData): React.ReactNode => (
	<Stat data-testid="counter-findings" data-value={data.stats.findings} label="Findings" value={data.stats.findings} />
);

/** What was compared, and against what: the paragraph under the kind tiles. */
export const comparedNote = (meta: ReportMeta): React.ReactNode => (
	<>
		Compared {entities(meta.entityCount ?? 0)} against each other in {meta.filesScanned} file(s).
	</>
);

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
