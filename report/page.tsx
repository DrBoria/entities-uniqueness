"use strict";

// packages/entities-uniqueness/report/page.tsx — the EU report's own view (§1.2
// level 3: "decision-maker/decide.ts, report/{format.ts,page.tsx}"): the old EU
// SPA shell. It writes the root mount point, the document as the `#utils-data`
// JSON script and the inlined React bundle built at package build time by
// `scripts/build-report-bundle.mjs`. The core's one report writer
// (`@md-code/eslint-plugin/report/html`) wraps this markup into the page.

import { getBundle } from "./user-report/build/bundle.js";

/** The test ids the restored EU view writes: the vocabulary of its DOM. */
export const REPORT_TEST_IDS = {
	page: "header",
	tab: (key: string): string => `tab-${key}`,
	panel: (key: string): string =>
		key === "summary" ? "counter-findings" : key === "folders" ? "folder-tree" : "findings-count",
	counter: (key: string): string => `counter-${key}`,
	thresholds: "legend",
	tableFindings: "findings-count",
	tableFolders: "folder-tree",
	folderNode: "folder-node",
	rowFinding: "finding-row",
	cellKind: "cell-kind",
	cellSeverity: "cell-kind",
	cellA: "cell-a",
	cellB: "cell-b",
	cellConfidence: "cell-score",
	pairPanel: "pair-panel",
	pairTitle: "pair-loc-a",
	pairLocA: "pair-loc-a",
	pairLocB: "pair-loc-b",
	memberSwitcher: "member-switcher",
	memberOption: "member-tab",
	memberPrev: "member-prev",
	memberNext: "member-next",
	memberLabel: "member-switcher-label",
	pairConnections: "pair-connections",
	pairConnection: "pair-connection",
	pairCli: "pair-cli",
	pairHighlight: "diff-row",
	pairDetails: "pair-details",
} as const;

/** The data attributes the restored EU view writes on the nodes a reader reads. */
export const REPORT_ATTRS = {
	id: "data-finding-id",
	findingId: "data-finding-id",
	kind: "data-kind",
	kindCode: "data-kind-code",
	category: "data-top-signal",
	rule: "data-rule",
	severity: "data-tier",
	confidence: "data-score",
	a: "data-a",
	b: "data-b",
	members: "data-members",
	value: "data-value",
	path: "data-path",
	count: "data-count",
	member: "data-member",
	place: "data-path",
} as const;

/** The tabs of the restored EU report, in reading order. */
export const REPORT_TABS: readonly { readonly key: string; readonly label: string }[] = [
	{ key: "summary", label: "Summary" },
	{ key: "folders", label: "By folder" },
	{ key: "findings", label: "Findings" },
];

/** The Summary counters of the restored EU report. */
export const REPORT_COUNTER_KEYS: readonly string[] = ["findings"];

/** The JSON payload id the EU view's own script reads. */
const PAYLOAD_ID = "utils-data";

/** Text safe inside a `<script>` element: it can never close the tag early. */
const escapeForScript = (text: string): string => text.replace(/<\/script/gi, "<\\/script");

/** JSON safe to place inside a `<script type="application/json">` element. */
const scriptJson = (value: unknown): string => escapeForScript(JSON.stringify(value ?? null));

/**
 * Render the EU report document to the old SPA shell: the root mount point, the
 * payload JSON script and the inlined bundle. The payload is the `ReportData`
 * document the EU view reads (`formatEuReport`); an unknown payload is written
 * as `null` and the view opens on an empty run.
 */
export const renderReportHtml = (payload: unknown): string => {
	const bundle = escapeForScript(getBundle());

	return (
		`<div id="root"></div>` +
		`<script type="application/json" id="${PAYLOAD_ID}">${scriptJson(payload)}</script>` +
		`<script>${bundle}</script>`
	);
};

export default renderReportHtml;
