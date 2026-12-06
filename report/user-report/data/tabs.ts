"use strict";

// The page's screens, declared once for both sides of the report: the hash
// router in the browser and the payload's own `meta.tabs` read this list, so the
// frame, the router and a page test can never disagree about which tabs exist.
//
// THREE tabs — what the run concluded, where it is, which rows are worth
// opening. The pair page is a deep link (`#/pair?id=…`), never a tab.

export interface ReportTab {
	key: string;
	label: string;
	/** A page reachable by link but not offered as a tab. */
	nav?: boolean;
}

export const ROUTES: readonly ReportTab[] = [
	{ key: "summary", label: "Summary" },
	{ key: "folders", label: "By folder" },
	{ key: "findings", label: "Findings" },
	{ key: "pair", label: "Pair", nav: false },
];

/** The tab strip entries, in declaration order. */
export const NAV: readonly { key: string; label: string }[] = ROUTES.filter((route) => route.nav !== false).map(
	({ key, label }) => ({ key, label }),
);
