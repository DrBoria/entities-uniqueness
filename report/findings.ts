"use strict";

// FINDINGS: one diagnostic per PAIR, on side A, rendered exactly once.
//
// The rule reports what this module produced — the same text in the CLI (read back
// from `eu_findings`) and in the editor (computed live from the current file's
// text). One renderer for both is what keeps the two from drifting apart.
//
// A message carries the engine's SCORE as a plain number with two decimals and
// the per-category scores that produced it. It never prints a percentage and
// never calls the number a confidence: the number IS the score the configured
// cut was compared against.

import { CODE, EXCLUDED_USAGE, KIND, RULE_ID, SIGNAL_ORDER } from "@md-code/entities-uniqueness/constants";
import { DEFAULT_SEVERITY } from "@md-code/entities-uniqueness/config/defaults";
import type { Match } from "@md-code/entities-uniqueness/decision-maker";
import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";

const tick = (value: number): string => value.toFixed(2);

/** The per-category numbers a pair carries, keyed by category id. */
type Scores = Readonly<Record<string, number>>;

/** One side of a verdict, reduced to what a finding needs. */
type Side = { readonly name: string; readonly sourceFile?: string; readonly line?: number; readonly kind?: string };

/** A flattened pair: the two sides, the score the message prints, the kind. */
interface FlatPair {
	readonly a: Side;
	readonly b: Side;
	readonly score: number;
	readonly scores: Scores;
	readonly kind: string;
	readonly tier: string | null;
	readonly reason: string;
	readonly excluded: readonly string[];
}

/** What one finding is rendered from. */
interface Hit {
	readonly self: Side;
	readonly other: Side;
	readonly score: number;
	readonly scores: Scores;
	readonly kind: string;
	readonly tier: string | null;
	readonly excluded: readonly string[];
}

/** A database row, as `store.ts` hands it back. */
interface FindingRowLike {
	readonly path: string;
	readonly line: number;
	readonly column: number;
	readonly endLine: number;
	readonly endColumn: number;
	readonly severity: number;
	readonly rule: string;
	readonly kind?: string | null;
	readonly message: string;
}

/** A message descriptor — a code and its data, never a severity. */
interface Descriptor {
	readonly line: number;
	readonly column: number;
	readonly endLine: number;
	readonly endColumn: number;
	readonly messageId: string;
	readonly data: Readonly<{ reason: string }>;
	readonly message: string;
}

/** The per-category numbers of the sentence, in the report's own order. */
const categoryText = (scores: Scores): string =>
	SIGNAL_ORDER.map((key) => `${key} ${tick(scores[key] ?? 0)}`).join(", ");

/** The one sentence a finding carries, everywhere. */
const sentenceOf = (hit: Hit): string => {
	const part = hit.kind === KIND.DuplicatedPart ? "a part of " : "";
	const base = `\`${hit.self.name}\` repeats ${part}\`${hit.other.name}\` — score ${tick(hit.score)} (${categoryText(hit.scores)})`;

	return hit.excluded.length === 0 ? base : `${base}${EXCLUDED_USAGE.Sentence}${hit.excluded.join(", ")}`;
};

/** The word a kind is reported under: one message id per kind. */
const codeOfKind = (kind: string | null): string =>
	kind === CODE.GroupOfDuplicates
		? CODE.GroupOfDuplicates
		: kind === KIND.DuplicatedPart
			? CODE.DuplicatedPart
			: CODE.Duplicate;

/** The one sentence a pair carries, everywhere. */
const pairMessageOf = (match: Match): string =>
	sentenceOf({
		self: sideOf(match.a),
		other: sideOf(match.b),
		score: match.decision.score,
		scores: scoresOfVerdict(match.decision),
		kind: match.kind,
		tier: match.tier,
		excluded: match.decision.excluded ?? [],
	});

/** The two sides of a verdict, and the numbers the sentence prints. */
const sideOf = (entity: EntityLike): Side => ({
	name: String(entity.name ?? ""),
	...(entity.sourceFile === undefined ? {} : { sourceFile: entity.sourceFile }),
	...(entity.line === undefined ? {} : { line: entity.line }),
	...(entity.kind === undefined ? {} : { kind: entity.kind }),
});

const scoresOfVerdict = (decision: Match["decision"]): Scores =>
	Object.fromEntries(Object.entries(decision.signals).map(([key, category]) => [key, category.score]));

/** The pair as the report and `eu_pairs` want it. */
const flatten = (matches: readonly Match[]): FlatPair[] =>
	matches.map((match) => ({
		a: sideOf(match.a),
		b: sideOf(match.b),
		score: match.decision.score,
		scores: scoresOfVerdict(match.decision),
		kind: match.kind,
		tier: match.tier,
		reason: match.reason,
		excluded: match.decision.excluded,
	}));

/** A finding row as the database stores it: 1-based line/column and the sentence. */
const findingRow = (path: string, hit: Hit) => ({
	path,
	line: hit.self.line ?? 1,
	column: 1,
	endLine: hit.self.line ?? 1,
	endColumn: 1,
	// The DB keeps a row severity for the catalog's counters; the descriptor does
	// not, so the consumer's own rule severity is never overridden by a number
	// from here.
	severity: DEFAULT_SEVERITY,
	rule: RULE_ID,
	kind: hit.kind,
	message: sentenceOf(hit),
});

/** One row per PAIR, on A's location, in path/line order. */
const findingsOf = (matches: readonly FlatPair[]) => {
	const rows = [];
	for (const match of matches) {
		if (!match.a.sourceFile) continue;
		rows.push(findingRow(match.a.sourceFile, { ...match, self: match.a, other: match.b }));
	}

	return rows.sort(
		(left, right) => left.path.localeCompare(right.path) || left.line - right.line || left.message.localeCompare(right.message),
	);
};

/** The same pair as `eu_pairs` stores it: the engine's whole decision, as JSON. */
const pairRows = (matches: readonly Match[]) =>
	matches.map((match) => ({
		a: match.a.id,
		b: match.b.id,
		filter: "kept",
		// THE ENGINE'S OWN ANSWER, WHOLE: similarity, the categories with their
		// weights and items, mass, n, k, validity, volume, confidence, score,
		// threshold, match — and the kind it decided. A warm run parses this back,
		// so the page it writes states the same numbers the cold run decided with.
		signals: JSON.stringify(match.decision),
		confidence: match.decision.confidence,
		tier: match.tier,
		reason: match.reason,
		// The KIND is part of the verdict: a stored row without it would read as a
		// different finding than the run decided.
		kind: match.kind ?? null,
	}));

// A category score the page keeps, or null when nothing was compared in it.
const signalScore = (category: unknown): number | null => {
	if (typeof category !== "object" || category === null) return null;
	const items = Reflect.get(category, "items");
	const score = Reflect.get(category, "score");

	return Array.isArray(items) && items.length > 0 && typeof score === "number" ? score : null;
};

/** A database row → what `context.report` takes (0-based, no severity). */
const descriptorOf = (row: FindingRowLike): Descriptor => ({
	line: row.line,
	column: Math.max(0, row.column - 1),
	endLine: row.endLine,
	endColumn: Math.max(0, row.endColumn - 1),
	messageId: codeOfKind(row.kind),
	data: { reason: row.message },
	message: row.message,
});

/** The same rows, straight from a pair list: the editor's path. */
const descriptorsFor = (matches: readonly FlatPair[], relPath: string): Descriptor[] =>
	matches
		.filter((match) => match.a.sourceFile === relPath)
		.map((match) => descriptorOf(findingRow(relPath, { ...match, self: match.a, other: match.b })));

export { RULE_ID, categoryText, codeOfKind, descriptorOf, descriptorsFor, findingsOf, flatten, pairMessageOf, pairRows, sentenceOf, signalScore, tick };
export type { Descriptor, FindingRowLike, FlatPair, Hit, Scores, Side };
