"use strict";

// THE LINKS MODULE: one function resolves a pair's semantic links per signal
// (`linksBySignal`), and everything that draws or reports a correspondence calls
// it — the report page and the build phase share this single implementation.
//
// Files: `by-signal.ts` (the per-signal builders), `fact-links.ts` (one ribbon
// per scored fact), `values.ts` (one ribbon per value leaf), `table.ts` (the flat
// table the report and catalog print), `pairs.ts` (the ONE build-time
// computation every artifact reads), `types.ts` (the shapes), `word.ts` (the
// labels).

export { linksBySignal } from "./by-signal";
export { linksTable, pairKeyOf } from "./table";
export { collectPairFacts } from "./pairs";
export type { PairLink, LinksBySignal, PairSide } from "./table";
export type { PairFacts, PairToLink, PairEntity, MatchSide, PairLinksInput } from "./pairs";
