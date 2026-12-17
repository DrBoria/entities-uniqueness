"use strict";

// The vocabulary of the report, in one place:
//
//   rowsOf(comp) -> rows[]
//
// Every row is the same SHAPE, whatever produced it, and every sentence comes
// from a CODE (`./codes`):
//
//   { id, code, params, kind, label, color,      what it says and how it looks
//     left, right,                                the two places (or one)
//     confidence, tier,                           the numbers
//     message,                                    the rule's own sentence
//     fix,                                        the repair, structured
//     decision,                                   per-signal scores + why lines
//     evidence, dropped, members }                the raw material behind it
//
// This is the single producer: the HTML page consumes these rows. No renderer
// parses a sentence, and no producer writes one.

import { kindOf, severityBadge } from "./vocabulary/labels";
import { render, kindOfCode } from "./codes";
import { explain } from "./explain";
import { effectiveMembers } from "@md-code/entities-uniqueness/report/matchers/effective";
import { CODE, KIND, SIDE, TIER, severityOf } from "@md-code/entities-uniqueness/constants";
import type { Match } from "@md-code/entities-uniqueness/decision-maker";
import type { Dropped } from "@md-code/entities-uniqueness/filter";
import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";
import * as asks from "@md-code/entities-uniqueness/report/asks";

/** An entity place: the report only needs where it is and what it is called. */
const place = (entity: EntityLike) => ({
	name: entity.name ?? null,
	path: entity.sourceFile ?? entity.path ?? null,
	line: entity.line ?? null,
	endLine: entity.endLine ?? entity.line ?? null,
	kind: entity.kind ?? null,
});

const conf = (value: number | null | undefined): string => (typeof value === "number" && Number.isFinite(value) ? value.toFixed(2) : "n/a");

/** One row of the page: what it is, where it is, and how sure the engine is. */
export interface Row {
	readonly id: string;
	readonly code: string;
	readonly params: Readonly<Record<string, string>>;
	readonly kind: string;
	readonly label: string;
	readonly color: string;
	readonly severity: string;
	readonly severityLabel: string;
	readonly severityColor: string;
	readonly left: Readonly<Record<string, unknown>> | null;
	readonly right: Readonly<Record<string, unknown>> | null;
	readonly confidence: number | null;
	readonly tier: string | null;
	readonly message: string;
	readonly fix: unknown;
	readonly decision: unknown;
	readonly evidence: Readonly<Record<string, unknown>>;
	readonly dropped: Readonly<Record<string, unknown>> | null;
	readonly members: readonly unknown[] | null;
}

const rowOf = (input: {
	readonly id: string;
	readonly code: string;
	readonly params: Readonly<Record<string, string>>;
	readonly left: Readonly<Record<string, unknown>> | null;
	readonly right: Readonly<Record<string, unknown>> | null;
	readonly message: string;
	readonly fix: unknown;
	readonly decision: unknown;
	readonly evidence?: Readonly<Record<string, unknown>>;
	readonly dropped?: Readonly<Record<string, unknown>> | null;
	readonly members?: readonly unknown[] | null;
	readonly confidence: number | null;
	readonly tier: string | null;
}): Row => {
	const kind = kindOfCode(input.code) ?? KIND.Partial;
	const meta = kindOf(kind);
	// KIND names WHAT the row is; SEVERITY (a separate axis) is the small badge beside it.
	const severity = severityOf(kind);
	const badge = severityBadge(severity);

	return {
		id: input.id,
		code: input.code,
		params: input.params,
		kind,
		label: meta.label,
		color: meta.color,
		severity,
		severityLabel: badge.label,
		severityColor: badge.color,
		left: input.left,
		right: input.right,
		confidence: input.confidence,
		tier: input.tier,
		message: input.message,
		fix: input.fix,
		decision: input.decision,
		evidence: input.evidence ?? {},
		dropped: input.dropped ?? null,
		members: input.members ?? null,
	};
};

/** The code for a KIND: `duplicate` and `duplicatedPart` are the two verdicts. */
const codeOfKind = (kind: string | null | undefined): string =>
	kind === KIND.Duplicate ? CODE.Duplicate : kind === KIND.Alias ? CODE.Alias : kind === KIND.Inclusion ? CODE.Inclusion : CODE.Partial;

/** One decided pair, as the page reads it. The message IS the rule's own sentence. */
const pairRow = (match: Match, ignoredMembers: readonly string[] = []): Row => {
	const decision = explain(match.decision, effectiveMembers(match.a, match.b, { ignoredMembers }));
	const code = codeOfKind(match.kind ?? match.decision.kind);
	const left = place(match.a);
	const right = place(match.b);
	const fix =
		code === CODE.Duplicate
			? asks.useShared(left, right)
			: code === CODE.Partial
				? asks.extractType(left, right, [])
				: asks.none();

	return rowOf({
		id: `${code}:${left.path}#${left.name}=>${right.path}#${right.name}`,
		code,
		params: { left: `\`${left.name}\``, right: `\`${right.name}\``, confidence: conf(decision.score) },
		left: { ...left, side: SIDE.A },
		right: { ...right, side: SIDE.B },
		message: match.reason,
		fix,
		decision,
		evidence: { reason: match.reason, excluded: match.decision.excluded },
		confidence: match.decision.confidence,
		tier: match.tier,
	});
};

/** One pair the filter set aside, as the page reads it (never a row of the list). */
const droppedRow = (dropped: Dropped): Row => {
	const left = place(dropped.a);
	const right = place(dropped.b);
	const why = dropped.reason;

	return rowOf({
		id: `dropped:${left.path}#${left.name}=>${right.path}#${right.name}`,
		code: CODE.FilteredOut,
		params: { left: `\`${left.name}\``, right: `\`${right.name}\``, reason: why },
		left: { ...left, side: SIDE.A },
		right: { ...right, side: SIDE.B },
		message: render(CODE.FilteredOut, { left: `\`${left.name}\``, right: `\`${right.name}\``, reason: why }),
		fix: asks.none(),
		decision: null,
		evidence: { filter: dropped.filter, reason: why },
		dropped: { filter: dropped.filter, reason: why },
		confidence: null,
		tier: null,
	});
};

/** Every row the run produced, in one flat list: the decided pairs, then what was filtered out. */
const rowsOf = (comp: { readonly matches?: readonly Match[]; readonly dropped?: readonly Dropped[]; readonly ignoredMembers?: readonly string[] }): Row[] => {
	const order: Readonly<Record<string, number>> = { [TIER.Error]: 0, [TIER.Warn]: 1 };
	const ignored = comp.ignoredMembers ?? [];
	const matches = [...(comp.matches ?? [])].sort(
		(left, right) => (order[left.tier ?? ""] ?? 3) - (order[right.tier ?? ""] ?? 3) || (right.decision?.confidence ?? 0) - (left.decision?.confidence ?? 0),
	);

	return [...matches.map((match) => pairRow(match, ignored)), ...(comp.dropped ?? []).map(droppedRow)];
};

export { codeOfKind, conf, droppedRow, pairRow, place, rowsOf };
