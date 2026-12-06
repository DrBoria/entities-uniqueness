"use strict";

// The vocabulary of the report, in one place:
//
//   describeComp(comp) -> findings[]
//
// Every finding is the same SHAPE, whatever produced it, and every sentence comes
// from a CODE (`./codes`):
//
//   { id, code, params, kind, label, color,      what it says and how it looks
//     left, right,                                the two places (or one)
//     confidence, tier,                           the numbers
//     message,                                    render(code, params)
//     fix,                                        the repair, structured
//     decision,                                   per-signal scores + why lines
//     evidence, dropped, members }                the raw facts behind it
//
// This is the single producer: the markdown report, the HTML page and (through
// `render`) the ESLint message all consume the same objects. No renderer parses
// a sentence, and no producer writes one.
//
// Entities compares all pairs SYMMETRICALLY ({a, b}), unlike utils' app/canonical
// asymmetry. The two sides are just A and B; there is no "canonical folder".

import { kindOf, severityBadge } from "./vocabulary/labels";
import { pairMessageOf } from "@md-code/entities-uniqueness/report/findings";
import { render, kindOfCode } from "./codes";
import { explain } from "./explain";
import { effectiveMembers } from "@md-code/entities-uniqueness/report/matchers/effective";
import { CODE, KIND, SIDE, TIER, severityOf } from "@md-code/entities-uniqueness/constants";
import * as asks from "@md-code/entities-uniqueness/report/asks";

// An entity place: the report only needs where it is and what it is called.
const place = (entity) => ({
	name: entity?.name ?? null,
	path: entity?.sourceFile ?? entity?.path ?? null,
	line: entity?.line ?? null,
	endLine: entity?.endLine ?? entity?.line ?? null,
	kind: entity?.kind ?? null,
});

const conf = (value) => (Number.isFinite(value) ? value.toFixed(2) : "n/a");

const finding = ({
	id,
	code,
	params,
	left,
	right = null,
	fix,
	decision = null,
	evidence = {},
	dropped = null,
	members = null,
	suffix = "",
}) => {
	const kind = kindOfCode(code) ?? KIND.Partial;
	const meta = kindOf(kind);
	// KIND names WHAT the finding is; SEVERITY (a separate axis) is the small
	// badge beside it.
	const severity = severityOf(kind);
	const badge = severityBadge(severity);

	return {
		id,
		code,
		params,
		kind,
		label: meta.label,
		color: meta.color,
		severity,
		severityLabel: badge.label,
		severityColor: badge.color,
		left,
		right,
		confidence: decision ? decision.confidence : null,
		tier: decision ? decision.tier : null,
		message: `${render(code, params)}${suffix}`,
		fix,
		decision,
		evidence,
		dropped,
		members,
	};
};

// The code for a KIND: `duplicate` and `partial` are the two verdicts, an alias is
// is reuse rather than duplication, and every legacy band (`extract`,
// `inclusion`) reads as the verdict it always meant.
const codeOfKind = (kind) =>
	kind === KIND.Duplicate
		? CODE.Duplicate
		: kind === KIND.Alias
			? CODE.Alias
			: kind === KIND.Inclusion
				? CODE.Inclusion
				: CODE.Partial;

const pairFinding = (match, opts = {}) => {
	// The effective compared-member set is the SAME list the report models use: the
	// decision-maker already scored without the ignored members, and the payload
	// states them so no screen can invent a comparison.
	const decision = explain(match.decision, effectiveMembers(match.a, match.b, opts));
	const code = codeOfKind(match.kind ?? match.decision.kind);
	const left = place(match.a);
	const right = place(match.b);
	const fix =
		code === CODE.Duplicate
			? asks.useShared(left, right)
			: code === CODE.Partial
				? asks.extractType(left, right, match.decision.shared ?? [])
				: asks.none();

	const built = finding({
		id: `${code}:${left.path}#${left.name}=>${right.path}#${right.name}`,
		code,
		params: {
			left: `\`${left.name}\``,
			right: `\`${right.name}\``,
			confidence: conf(decision.score),
		},
		left: { ...left, side: SIDE.A },
		right: { ...right, side: SIDE.B },
		fix,
		decision,
		// The shared imported types the score was compared WITHOUT: the page states
		// them under the pair, with the same words the sentence carries.
		evidence: { reason: match.reason, excluded: match.decision.excluded },
	});

	// THE PAGE PRINTS THE RULE'S SENTENCE, NOT ONE OF ITS OWN: the CLI block and the
	// ESLint message are the same string, by construction.
	return { ...built, message: pairMessageOf(match) };
};

const droppedFinding = (dropped, opts = {}) => {
	const match = dropped.match ?? dropped;
	const decision = explain(match.decision, effectiveMembers(match.a, match.b, opts));
	const left = place(match.a);
	const right = place(match.b);
	const why = dropped.reason ?? "";

	return finding({
		id: `dropped:${left.path}#${left.name}=>${right.path}#${right.name}`,
		code: CODE.FilteredOut,
		params: { left: `\`${left.name}\``, right: `\`${right.name}\``, reason: why },
		left: { ...left, side: SIDE.A },
		right: { ...right, side: SIDE.B },
		fix: asks.none(),
		decision,
		evidence: { filter: dropped.filter, reason: why },
		suffix: ` Filtered out by \`${dropped.filter ?? "filter"}\`: ${why}`,
		dropped: { filter: dropped.filter, reason: why },
	});
};

// Every finding the run produced, in one flat list. The order is the reading
// order of the terminal report: verdicts (duplicate → partial), then what was
// filtered out.
const describeComp = (comp) => {
	const out = [];
	const order = { [TIER.Error]: 0, [TIER.Warn]: 1 };
	const opts = { ignoredMembers: comp.ignoredMembers ?? [], tuning: comp.tuning ?? {} };
	const matches = [...(comp.matches ?? [])].sort(
		(a, b) =>
			(order[a.tier] ?? 3) - (order[b.tier] ?? 3) || (b.decision?.confidence ?? 0) - (a.decision?.confidence ?? 0),
	);
	for (const match of matches) out.push(pairFinding(match, opts));
	(comp.dropped ?? []).forEach((d) => out.push(droppedFinding(d, opts)));

	return out;
};

export { describeComp, pairFinding, droppedFinding, place, conf };
