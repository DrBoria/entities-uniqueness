"use strict";

// THE LINKS MODULE: one function resolves a pair's semantic links per signal
// (`linksBySignal`), and everything that draws or reports a correspondence calls
// it — the report page and the group message share this single implementation.
//
// Files: `by-signal.ts` (the per-signal builders), `ribbon-links.ts` (one ribbon
// per scored detail), `values.ts` (one ribbon per value leaf), `table.ts` (the
// flat table the group message prints), `pairs.ts` (the ONE run-time
// computation every artifact reads), `types.ts` (the shapes), `word.ts` (the
// labels).

export { linksBySignal } from "./by-signal";
export { linksTable, pairKeyOf } from "./table";
export { collectPairLanes } from "./pairs";
export type { LinksBySignal, PairSide } from "./table";
export type { PairLanes, PairToLink, PairEntity, MatchSide, PairLanesInput } from "./pairs";
