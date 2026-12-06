// The page's own payload, read as DATA — the one place the three page tests
// agree on what the document says. Nothing here imports the rule, a finding or
// a React component: the helpers only parse the JSON the written page embeds.

/** One finding row the page carries (a folded member or a group row included). */
export interface PageFindingRow {
	id: string;
	/** The pair page this row opens. */
	pairId?: string | null;
	kind?: string;
	label?: string;
	/** The final score (`S × C`) the row prints. */
	score?: number | null;
	/** The sentence the row carries, when the rule wrote one. */
	message?: string;
	folded?: boolean;
	groupId?: string;
	members?: readonly { score?: number | null }[];
	clusterMembers?: readonly { score?: number | null }[];
	confidence?: number;
	clusterConfidence?: number;
}

/** One group as the page lists it. */
export interface PageGroup {
	id: string;
	name: string;
	label?: string;
	count: number;
	members: readonly unknown[];
	minScore?: number | null;
}

/** One finding kind with its count. */
export interface PageKind {
	id: string;
	label: string;
	count: number;
}

/** The run's counters. */
export interface PageStats {
	findings: number;
	pairs: number;
	groups: number;
	folders: number;
}

/** The engine's decision for one pair page. */
export interface PageDecision {
	score?: number;
}

/** The `#utils-data` payload a uniqueness page embeds. */
export interface PageData {
	meta?: Readonly<Record<string, unknown>>;
	stats: PageStats;
	kinds: readonly PageKind[];
	findings: readonly PageFindingRow[];
	groups: readonly PageGroup[];
	decisions?: Readonly<Record<string, PageDecision>>;
	config?: { threshold?: number };
}

/** Parse the JSON payload out of a written page. */
export const pageDataOf = (html: string): PageData => {
	const match = /<script type="application\/json" id="utils-data">([\s\S]*?)<\/script>/.exec(html);
	if (match === null) throw new Error("the page carries no #utils-data payload");

	return JSON.parse(match[1]) as PageData;
};

/**
 * Every string a reader can see in the payload: the header's meta values, the
 * counters, the kind labels, the row labels and the group labels. Comments and
 * internal field names are not visible, so this is what a wording test reads.
 */
export const visibleVocabulary = (data: PageData): string =>
	JSON.stringify({
		meta: data.meta ?? {},
		stats: data.stats,
		kinds: data.kinds.map((kind) => kind.label),
		findings: data.findings.map((finding) => finding.label ?? null),
		groups: data.groups.map((group) => group.label ?? group.name),
	}).toLowerCase();
