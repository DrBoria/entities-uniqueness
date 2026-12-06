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

import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";

import { ensureDir } from "@md-code/utils/fs";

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
	writeOverview: (data: unknown, file: string) => { path: string };
};

/** The collector and the writer, required lazily: the rule never loads them. */
const loadLayer = (): PageLayer => lazyRequire("./user-report") as PageLayer;

/**
 * The page, when a path is configured: collected from the in-memory result and
 * written in one rename. A failure leaves no page and no console line: the rule's
 * streams carry ESLint's output only.
 */
const writePage = (config: ReportConfig, result: ReportResult): string | null => {
	if (!config.overviewPath) return null;
	try {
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
		ensureDir(path.dirname(config.overviewPath));
		const tmp = `${config.overviewPath}.tmp`;
		layer.writeOverview(data, tmp);
		fs.renameSync(tmp, config.overviewPath);

		return config.overviewPath;
	} catch {
		return null;
	}
};

/** What one run wrote: the page, or nothing. */
const writeReport = (config: ReportConfig, result: ReportResult): { overviewPath: string | null } => ({
	overviewPath: writePage(config, result),
});

export { writePage, writeReport, type ReportConfig, type ReportResult };
