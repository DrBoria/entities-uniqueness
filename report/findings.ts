"use strict";

// FINDINGS: one diagnostic per PAIR, on side A, rendered exactly once.
//
// The rule reports what this module produced — the same text in the CLI (read back
// from `eu_findings`) and in the editor (computed live from the current file's
// text). One renderer for both is what keeps the two from drifting apart: the
// message template lives here, not in the rule.

import { CODE, KIND, RULE_ID, severityOfTier } from "../constants";
import { PHRASES, fill } from "./errorTypes/vocabulary/phrases";

// ONE WORDING, EVERYWHERE. The diagnostic, the terminal block and the page all
// say the same sentence, rendered from the same template (`phrases.ts`): a
// duplicate "repeats" the other side, a partial "shares a large part". The old
// `Entity "A" is a duplicate of "B" in <path>` text is gone — it said the same
// thing a second way, and it is the pair, not the path, that is the finding.
const sentenceOf = (hit) =>
	fill(hit.kind === KIND.Partial ? PHRASES.extract : PHRASES.duplicate, {
		left: `\`${hit.self.name}\``,
		right: `\`${hit.other?.name ?? ""}\``,
		confidence: `${(hit.confidence ?? 0).toFixed(2)} (${Math.round((hit.confidence ?? 0) * 100)}%)`,
	});

// ONE PAIR, ONE RECORD, ONE DIRECTION. A pair is compared once and reported once,
// on the side the decision-maker made A: the reverse direction is neither compared
// nor printed, and B gets no message for this pair. `matches` is the flattened
// catalog shape ({a, b, confidence, tier, kind, reason}).
const hitOf = (m) => ({
	self: m.a,
	other: m.b,
	confidence: m.confidence || 0,
	reason: m.reason || "",
	tier: m.tier,
	kind: m.kind,
});

// A finding row as the database stores it: 1-based line and column, the rendered
// message, and the pair it came from (so a database row can be traced back).
// `severity` is the finding's TIER (1 = error tier, 2 = warn tier): the lint
// severity is the one the consumer configures for the rule.
const findingRow = (path, hit) => ({
	path,
	line: hit.self.line,
	column: 1,
	endLine: hit.self.line,
	endColumn: 1,
	severity: severityOfTier(hit.tier) === "error" ? 1 : 2,
	rule: RULE_ID,
	kind: hit.kind ?? null,
	message: sentenceOf(hit),
	pairA: hit.aId ?? null,
	pairB: hit.bId ?? null,
});

// The pair as the report and `eu_pairs` want it: the two sides reduced to what a
// finding needs, and the evidence as one row per signal.
const sideOf = (e) => ({
	name: e.name,
	sourceFile: e.sourceFile,
	line: e.line,
	endLine: e.endLine,
	kind: e.kind,
	framework: e.framework,
});

const flatten = (matches) =>
	matches.map((m) => ({
		a: sideOf(m.a),
		b: sideOf(m.b),
		confidence: m.decision.confidence,
		kind: m.kind ?? m.decision.kind ?? null,
		tier: m.tier,
		reason: m.reason,
	}));

const pairRows = (matches) =>
	matches.map((m) => ({
		a: m.a.id,
		b: m.b.id,
		filter: "kept",
		signals: JSON.stringify(
			Object.fromEntries(Object.entries(m.decision.signals).map(([key, signal]) => [key, signalScore(signal)])),
		),
		confidence: m.decision.confidence,
		tier: m.tier,
		reason: m.reason,
	}));

// One row per PAIR, on A's location, whatever its tier: the rule reports all of
// them, and how loud a finding is comes from the rule's severity in the config.
const findingsOf = (matches) => {
	const rows = [];
	for (const match of matches) {
		if (!match.a?.sourceFile) continue;
		rows.push(findingRow(match.a.sourceFile, hitOf(match)));
	}

	return rows.sort((x, y) => x.path.localeCompare(y.path) || x.line - y.line || x.message.localeCompare(y.message));
};

// `decision.signals` is a record of per-signal results, and only a signal that found
// evidence has a score worth keeping: the catalog and `eu_pairs` store `null` for the
// rest, so a report can say "this signal stood down" instead of inventing a zero.
const field = (value: unknown, key: string): unknown =>
	value !== null && typeof value === "object" ? Reflect.get(value, key) : undefined;

const signalScore = (signal: unknown): number | null => {
	if (field(signal, "hasEvidence") === false) return null;
	const score = field(signal, "score");

	return typeof score === "number" ? score : null;
};

// A database row → what `context.report` takes. Columns are stored 1-based (the
// human convention) and reported 0-based (ESLint's own). The `messageId` is the
// finding's CODE, so a consumer reads a code and not a sentence.
const descriptorOf = (row) => ({
	line: row.line,
	column: Math.max(0, row.column - 1),
	endLine: row.endLine,
	endColumn: Math.max(0, row.endColumn - 1),
	severity: row.severity,
	// The code follows the KIND, not the target: the sentence already says
	// "repeats" or "shares a large part", so the id must name the same thing.
	messageId: row.kind === KIND.Alias ? CODE.Alias : row.kind === KIND.Partial ? CODE.Partial : CODE.Duplicate,
	data: { reason: row.message },
	message: row.message,
});

// The same rows, straight from a pair list: the editor's path, and the parity test's
// way of checking that a live file and a built file say the same thing. The live
// file is only an offender when it is A: the reverse direction prints nothing.
const descriptorsFor = (matches, relPath) =>
	matches.filter((m) => m.a?.sourceFile === relPath).map((m) => descriptorOf(findingRow(relPath, hitOf(m))));

export { RULE_ID, descriptorOf, descriptorsFor, findingsOf, flatten, pairRows, signalScore };
