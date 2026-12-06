"use strict";

// ONE COMPUTATION FOR EVERY CONSUMER. The build phase resolves each verdict's
// semantic links ONCE, with the same `analyze` and the same `linksBySignal` the
// page used to call itself, and hands the answer to every artifact that reads
// it: the markdown report prints it, the page draws it. No screen
// resolves a link of its own — a second computation is a second truth.

import * as path from "node:path";

import { analyze } from "@md-code/entities-uniqueness/report/matchers/index";
import { spanOf } from "@md-code/entities-uniqueness/report/user-report/data/source";
import type { ScoringConfig } from "@md-code/utils/evidence/scoring";

import { linksBySignal } from "./by-signal";
import { linksTable, pairKeyOf, type LinksBySignal, type PairLink, type PairSide } from "./table";
import type { SourceSpan } from "./types";

/** Everything one pair needs, stored under its key and read by the page. */
export interface PairFacts {
	/** The per-signal matcher models the page's legend and tabs read. */
	readonly analysis: Readonly<Record<string, unknown>>;
	/** The semantic links per signal, as `linksBySignal` answered them. */
	readonly links: LinksBySignal;
	/** The same links flat, as the report prints them. */
	readonly table: readonly PairLink[];
}

/** One side of a verdict: the report's own spelling of a pair end. */
export interface MatchSide extends PairSide {
	readonly line?: number;
	readonly endLine?: number;
}

/** One compared pair, as far as the links need it. */
export interface PairToLink {
	readonly a: MatchSide;
	readonly b: MatchSide;
}

/** One entity the links may resolve against, keyed by `sourceFile#name`. */
export interface PairEntity {
	readonly sourceFile: string;
	readonly name: string;
}

export interface PairLinksInput {
	/** The run's root: a relative side is resolved against it before reading. */
	readonly root: string;
	readonly matches: readonly PairToLink[];
	readonly entities: readonly PairEntity[];
	readonly ignoredMembers?: readonly string[];
	readonly tuning?: Readonly<Record<string, unknown>>;
	readonly scoring?: ScoringConfig;
}

const absolute = (root: string, rel: string): string => (path.isAbsolute(rel) ? rel : path.resolve(root, rel));

/**
 * Resolve every verdict's links once. A side whose source could not be read is
 * skipped (there is nothing to anchor a ribbon on); every other pair gets its
 * analysis, its per-signal links and the flat table, keyed by `pairKeyOf`.
 */
export const collectPairFacts = ({
	root,
	matches,
	entities,
	ignoredMembers = [],
	tuning = {},
	scoring,
}: PairLinksInput): Map<string, PairFacts> => {
	const candidates = new Map(entities.map((entity) => [`${entity.sourceFile}#${entity.name}`, entity]));
	const all = [...candidates.values()];
	const spans = new Map<string, SourceSpan | null>();
	const spanFor = (side: MatchSide): SourceSpan | null => {
		const rel = side.sourceFile ?? side.path ?? "";
		if (rel === "" || side.line === undefined) return null;
		const key = `${rel}:${side.line}:${side.endLine ?? side.line}`;
		const known = spans.get(key);
		if (known !== undefined) return known;
		const span = spanOf(absolute(root, rel), side.line, side.endLine ?? side.line);
		const value: SourceSpan | null = span.missing
			? null
			: { startLine: span.startLine, lines: span.lines.map((line) => line.text) };
		spans.set(key, value);

		return value;
	};
	const opts = { ignoredMembers: [...ignoredMembers], tuning, entities: all, ...(scoring === undefined ? {} : { scoring }) };
	const facts = new Map<string, PairFacts>();
	for (const match of matches) {
		const leftEntity = candidates.get(`${match.a.sourceFile ?? match.a.path}#${match.a.name}`);
		const rightEntity = candidates.get(`${match.b.sourceFile ?? match.b.path}#${match.b.name}`);
		if (leftEntity === undefined || rightEntity === undefined) continue;
		const left = spanFor(match.a);
		const right = spanFor(match.b);
		if (left === null || right === null) continue;
		const analysis = analyze(leftEntity, rightEntity, opts);
		const links = linksBySignal(analysis, leftEntity, rightEntity, { left, right });
		facts.set(pairKeyOf(match.a, match.b), { analysis, links, table: linksTable(links) });
	}

	return facts;
};
