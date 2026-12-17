"use strict";

// ONE COMPUTATION FOR EVERY CONSUMER. The report phase resolves each pair's
// semantic links ONCE, with the same `analyze` and the same `linksBySignal` the
// page draws, and hands the answer to every artifact that reads it: the group
// message draws its lines from it and the page draws its ribbons. No screen
// resolves a link of its own — a second computation is a second truth.
//
// The spans are read from the source the worker indexed: the form carries
// WHERE an entity is and the declaration's own lines, so neither the page nor
// the links ever re-read a row's text.

import { analyze } from "@md-code/entities-uniqueness/report/matchers/index";
import type { ScoringConfig } from "@md-code/utils/evidence/scoring";
import { spanLinesOf } from "@md-code/entities-uniqueness/report/user-report/data/source";

import { linksBySignal } from "./by-signal";
import { linksTable, pairKeyOf } from "./table";
import type { LinksBySignal, PairSide } from "./table";

/** Everything one pair needs, stored under its key and read by the page. */
export interface PairLanes {
	/** The per-signal matcher models the page's legend and tabs read. */
	readonly analysis: Readonly<Record<string, unknown>>;
	/** The semantic links per signal, as `linksBySignal` answered them. */
	readonly links: LinksBySignal;
	/** The same links flat, as the group message prints them. */
	readonly table: ReturnType<typeof linksTable>;
}

/** One side of a match: the report's own spelling of a pair end. */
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
	readonly line: number;
	readonly endLine: number;
}

export interface PairLanesInput {
	readonly root: string;
	readonly matches: readonly PairToLink[];
	readonly entities: readonly PairEntity[];
	readonly ignoredMembers?: readonly string[];
	readonly tuning?: Readonly<Record<string, unknown>>;
	readonly scoring?: ScoringConfig;
}

const keyOf = (side: MatchSide): string => `${side.sourceFile ?? side.path ?? ""}#${side.name ?? ""}`;

/**
 * Resolve every match's links once. A side whose source cannot be read is
 * skipped (there is nothing to anchor a ribbon on); every other pair gets its
 * analysis, its per-signal links and the flat table, keyed by `pairKeyOf`.
 */
export const collectPairLanes = ({ root, matches, entities, ignoredMembers = [], tuning = {}, scoring }: PairLanesInput): Map<string, PairLanes> => {
	const candidates = new Map(entities.map((entity) => [`${entity.sourceFile}#${entity.name}`, entity]));
	const all = [...candidates.values()];
	const opts = { ignoredMembers: [...ignoredMembers], tuning, entities: all, ...(scoring === undefined ? {} : { scoring }) };
	const lanes = new Map<string, PairLanes>();
	for (const match of matches) {
		const leftEntity = candidates.get(keyOf(match.a));
		const rightEntity = candidates.get(keyOf(match.b));
		if (leftEntity === undefined || rightEntity === undefined) continue;
		const left = spanLinesOf(root, leftEntity.sourceFile, leftEntity.line, leftEntity.endLine);
		const right = spanLinesOf(root, rightEntity.sourceFile, rightEntity.line, rightEntity.endLine);
		if (left === null || right === null) continue;
		const analysis = analyze(leftEntity, rightEntity, opts);
		const links = linksBySignal(analysis, leftEntity, rightEntity, { left, right });
		lanes.set(pairKeyOf(match.a, match.b), { analysis, links, table: linksTable(links) });
	}

	return lanes;
};
