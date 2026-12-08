"use strict";

// THE ONE ARTIFACT: the page.
//
// The page is rendered from an IN-MEMORY data object — there is no JSON catalog
// to write, and no folder of ours to fill. `overviewPath` is the only output
// switch: `false`/absent writes nothing, a path writes the page. The page is
// written on EVERY run with a path configured, warm runs included (the warm run
// builds the same object from the index, see `index/warm.ts`).
//
// A page that cannot be rendered is ONE sentence on stderr: the lint result is
// the rule's job, the page is a courtesy.

import { createRequire } from "node:module";

import { pageWriterOf, writeOverview } from "@md-code/eslint-plugin/report";
import { getBundle } from "./user-report/build/bundle";

const lazyRequire = createRequire(__filename);

/** What one run can say about the project, in the shape the page's collector reads. */
type ReportResult = {
	files: number;
	entityCount: number;
	/** The parsed entities the page rebuilds its panels from. */
	entities?: readonly unknown[];
	matches: readonly unknown[];
	dropped: readonly unknown[];
	pairsToCompare?: readonly unknown[];
	weights: Readonly<Record<string, number>>;
	thresholds: Readonly<{ error: number; warn: number }>;
	ignoredMembers: readonly string[];
	verbose: boolean;
	groupsOfDuplicates: readonly unknown[];
	/** The links resolved per pair; a warm run re-resolves them from the stored facts. */
	pairFacts?: unknown;
};

/** Where the page goes: the root its paths are relative to, and the file itself. */
type ReportConfig = {
	root: string;
	overviewPath: string | null;
};

type PageLayer = {
	collectOverviewData: (input: Record<string, unknown>) => unknown;
};

/** The collector and the writer, required lazily: the rule never loads them. */
const loadLayer = (): PageLayer => lazyRequire("./user-report") as PageLayer;

/**
 * The page, when a path is configured: collected from the in-memory result and
 * written in pieces by the one page writer every md-code rule uses, then moved
 * into place. A page that cannot be written is one sentence on stderr — the
 * lint result is still the rule's own.
 */
const writePage = (config: ReportConfig, result: ReportResult): string | null => {
	if (!config.overviewPath) return null;
	const layer = loadLayer();
	const data = layer.collectOverviewData({
		comp: result,
		repoRoot: config.root,
		config: {
			ignoredMembers: result.ignoredMembers,
			tuning: {},
			weights: result.weights,
			thresholds: result.thresholds,
			overviewPath: config.overviewPath,
		},
		// There is no catalog any more, and the page must not name one.
		catalogPath: null,
	});

	return writeOverview(config.overviewPath, pageWriterOf({ bundle: getBundle(), title: `Entities uniqueness — ${String((data as { meta?: { repoName?: unknown } }).meta?.repoName ?? "")}`, payloadId: "utils-data" }), data);
};

/** What one run wrote: the page, or nothing. */
const writeReport = (config: ReportConfig, result: ReportResult): { overviewPath: string | null } => ({
	overviewPath: writePage(config, result),
});

export { writePage, writeReport, type ReportConfig, type ReportResult };
