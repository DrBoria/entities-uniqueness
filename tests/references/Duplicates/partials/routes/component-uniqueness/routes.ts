// The page's screens, declared ONCE: the key the address bar names, the label the
// tab strip shows, and whether the tab is a top-level entry.
//
// FIVE tabs: what the run concluded (summary), where it is (by folder), which rows
// are worth opening (findings), which components copy one another (groups of
// duplicates) and which fragments are slices of a canonical component (partials).
// The single pair stays a reachable page without a tab of its own — the Summary's
// group list and every group row link to it.

export interface Route {
	key: string;
	label: string;
	/** A page reachable by link but not offered as a tab. */
	nav?: boolean;
}

export const ROUTES: readonly Route[] = [
	{ key: "summary", label: "Summary" },
	{ key: "folders", label: "By folder" },
	{ key: "findings", label: "Findings" },
	{ key: "groups", label: "Group of duplicates" },
	{ key: "parts", label: "Partials" },
	{ key: "pair", label: "Pair", nav: false },
];

/** The tab strip entries, in declaration order. */
export const NAV = ROUTES.filter((route) => route.nav !== false).map(({ key, label }) => ({ key, label }));
