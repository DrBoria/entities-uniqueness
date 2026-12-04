"use strict";

// THE LINK TABLE: the flat, printable form of one pair's semantic links — one
// row per link, in the order the report reads the signals. `linksBySignal` stays
// the only resolver; this module only projects its answer into the shape the
// three consumers share: the markdown report (`links …`), the catalog
// (`matches[].links`) and the page (one ribbon per link).

import { SIGNAL_ORDER } from "@md-code/entities-uniqueness/constants";
import { signalOf } from "@md-code/entities-uniqueness/report/errorTypes/vocabulary/labels";

import type { FactLink, FactLinkEnd } from "./types";

/** One link as the report prints it and the catalog stores it. `signal` is the
 *  report's own word for the group (`Methods`, `Properties`), so the catalog and
 *  the terminal name the same thing. */
export interface PairLink {
	readonly signal: string;
	readonly name: string;
	readonly aLine: number | null;
	readonly bLine: number | null;
}

/** The per-signal answer of `linksBySignal`, keyed by a signal name. */
export type LinksBySignal = Readonly<Record<string, readonly FactLink[]>>;

/** A pair side as any consumer spells it: a report finding or a catalog match. */
export interface PairSide {
	readonly name?: string | null;
	readonly path?: string | null;
	readonly sourceFile?: string | null;
}

const lineOf = (end: FactLinkEnd | null | undefined): number | null => (typeof end?.line === "number" ? end.line : null);

const pathOf = (side: PairSide | null | undefined): string => side?.sourceFile ?? side?.path ?? "";

/** The key a pair is stored under: `path#name=>path#name`, with the run's paths. */
export const pairKeyOf = (a: PairSide | null | undefined, b: PairSide | null | undefined): string =>
	`${pathOf(a)}#${a?.name ?? ""}=>${pathOf(b)}#${b?.name ?? ""}`;

/** The flat table of one pair's links, in the report's signal order. */
export const linksTable = (bySignal: LinksBySignal): PairLink[] => {
	const rows: PairLink[] = [];
	for (const signal of SIGNAL_ORDER) {
		for (const link of bySignal[signal] ?? []) {
			const name = link.left?.name ?? link.right?.name ?? "";
			if (name === "") continue;
			rows.push({ signal: signalOf(signal).label, name, aLine: lineOf(link.left), bLine: lineOf(link.right) });
		}
	}

	return rows;
};
