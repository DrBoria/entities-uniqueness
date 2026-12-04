// The report's tabs, declared ONCE.
//
// The frame renders the labels and the router says which one is open, so the
// order and the label of a screen cannot drift between the two.

/** One top-level entry of the report. `nav: false` screens are deep links only. */
export interface Route {
	label: string;
	key: string;
	nav?: boolean;
}

export const ROUTES: readonly Route[] = [
	{ key: "summary", label: "Summary" },
	{ key: "folders", label: "By folder" },
	// The four sections of the catalog, in the order a reader walks them: what the
	// rule printed, the groups it measured, the parts it could suggest, and the
	// pairs it measured and then removed.
	{ key: "duplicates", label: "Duplicates" },
	{ key: "groups", label: "Group of duplicates" },
	{ key: "partials", label: "Partials" },
	{ key: "filtered", label: "Filtered" },
	{ key: "pair", label: "Pair", nav: false },
];

/** The tab strip's entries, in declaration order. */
export const NAV: readonly { key: string; label: string }[] = ROUTES.filter((route) => route.nav !== false).map(
	({ key, label }) => ({ label, key }),
);
