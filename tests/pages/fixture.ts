"use strict";

// One sheet of the reference fixtures, run for real: the rule over a copy of the
// sheet, the page it writes, and the report model that reads that page. A page
// test never starts ESLint itself — it asks for a fixture and then compares what
// the browser shows with what the CLI printed for the very same run.
//
// THE CLI SIDE IS THE REPORT, NOT THE EDITOR FORMAT. The tool owns its markdown
// report, so the fixture reads the findings, the counters and the links from the
// same stderr a user sees, and the conclusions the run wrote into its catalog.

import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import {
	countersOfReport,
	findingsOfReport,
	linksOfReport,
	pairsOfMarkdown,
	runReferenceSheet,
	type CliFinding,
	type Link,
	type ReportFormat,
	type SheetRun,
} from "@md-code/utils/tests";
import { createReportPage, type ReportPage } from "@md-code/entities-uniqueness/tests/Model/page";

const PACKAGE_DIR = path.resolve(__dirname, "../..");
const REPOSITORY_DIR = path.resolve(PACKAGE_DIR, "../..");
const REFERENCE_FOLDER = path.join(PACKAGE_DIR, "tests/references");

/** The headings and the totals sentence the entity report writes. */
const REPORT: ReportFormat = {
	headings: { error: /^##\s+Errors\b/, warning: /^##\s+Warnings\b/ },
	summary:
		/Found (?<duplicate>\d+) duplicate pair\(s\) and (?<partial>\d+) partial pair\(s\)(?:\s*Folded into (?<group>\d+) group\(s\))?/,
};

/** The counters the report's own header states, keyed the way the page keys them. */
export type CliCounters = {
	findings: number;
	duplicates: number;
	groups: number;
	partials: number;
	errors: number;
	warnings: number;
	diff: number;
};

/** Where every page test leaves its screenshots and its HTML pages. */
export const ACCEPT_DIR = path.join(REPOSITORY_DIR, "reports/accept");
/** Where every page test leaves the page the run wrote, one file per sheet. */
export const HTML_DIR = path.join(ACCEPT_DIR, "html");

/**
 * The file name of a sheet's page. The group folder is folded into a prefix so
 * `Duplicates/duplicates/methods` reads as `duplicates-methods.html` while a
 * nested sheet such as `Duplicates/partials/routes` keeps both of its parts.
 */
const htmlNameOf = (sheet: string, variant?: string): string => {
	const leaf = sheet.replace(/^Duplicates\//, "").replace(/^NOT_Duplicates\//, "NOT_");
	const base = leaf.split("/").join("-");

	return variant === undefined ? `${base}.html` : `${base}-${variant}.html`;
};

/** The suffix that keeps two runs of one sheet (different options) apart. */
const variantOf = (options?: Readonly<Record<string, unknown>>): string | undefined => {
	if (options === undefined) return undefined;
	const flatten = (value: unknown): string => {
		if (value !== null && typeof value === "object") {
			return Object.entries(value as Record<string, unknown>)
				.map(([key, inner]) => `${key}-${flatten(inner)}`)
				.join("-");
		}

		return String(value);
	};
	const tokens = Object.entries(options)
		.map(([key, value]) => `${key}-${flatten(value)}`)
		.join("-")
		.replace(/[^A-Za-z0-9.]+/g, "-")
		.replace(/^-+|-+$/g, "");

	return tokens === "" ? undefined : tokens;
};

/** Copy the page a run wrote into `reports/accept/html`, overwriting the old one. */
const keepHtml = (sheet: string, variant: string | undefined, overview: string): void => {
	mkdirSync(HTML_DIR, { recursive: true });
	copyFileSync(overview, path.join(HTML_DIR, htmlNameOf(sheet, variant)));
};

// The page tests run the rule with a longer budget than the reference sheets: a
// fixture sheet is run twice (once per threshold, once for silence) and the
// first run also writes the HTML page.
const SHEET_TIMEOUT_MS = 180_000;

// A browser this machine already has. `playwright install` is never run here, so
// the bundled chromium build is usually absent; the headless shell the cache
// does hold is enough for a page of static HTML. `MD_CODE_CHROMIUM` overrides
// both.
const cachedShell = (): string | undefined => {
	const root = path.join(process.env.HOME ?? "", ".cache", "ms-playwright");
	try {
		const builds = readdirSync(root)
			.filter((name) => name.startsWith("chromium_headless_shell-"))
			.sort();
		const last = builds[builds.length - 1];
		if (last === undefined) return undefined;
		const binary = path.join(root, last, "chrome-headless-shell-linux64", "chrome-headless-shell");

		return existsSync(binary) ? binary : undefined;
	} catch {
		return undefined;
	}
};

/** The chromium binary to launch, or undefined to let playwright pick its default. */
export const browserPath = (): string | undefined => {
	if (process.env.MD_CODE_CHROMIUM !== undefined && process.env.MD_CODE_CHROMIUM !== "") {
		return process.env.MD_CODE_CHROMIUM;
	}
	const shell = cachedShell();
	if (shell !== undefined) return shell;
	const bundled = chromium.executablePath();

	return existsSync(bundled) ? bundled : undefined;
};

/** One fixture sheet: the run, the page model and the CLI-side facts it is compared with. */
export type ReportFixture = {
	run: SheetRun;
	/** The page the run wrote, as the browser shows it. */
	page: ReportPage;
	/** What the terminal printed for this very run, read back from its report. */
	report: {
		/** One row per pair the tier tables state. */
		findings: CliFinding[];
		/** The counters the report's own header states. */
		counters: CliCounters;
		/** The pairs of the report's tables (id, confidence, top signal). */
		pairs: ReturnType<typeof pairsOfMarkdown>;
		/** The links the report printed in one pair's block. */
		links(a: string, b: string): Link[];
	};
	/** The catalog the run wrote. */
	catalog: unknown;
	/** The page file the run wrote. */
	overview: string | null;
	close(): Promise<void>;
};

/**
 * Run one reference sheet and open the page it wrote. The sheet keeps its
 * temporary directory, so the page the browser reads and the report this returns
 * come from one and the same run.
 */
export const openReport = async (sheet: string, options?: Record<string, unknown>): Promise<ReportFixture> => {
	const run = await runReferenceSheet({
		packageDir: PACKAGE_DIR,
		plugin: "md-code-entities",
		rule: "entities-uniqueness",
		catalog: "entities-catalog.json",
		folder: REFERENCE_FOLDER,
		sheet,
		keep: true,
		overview: true,
		timeoutMs: SHEET_TIMEOUT_MS,
		options,
		catalogKeys: { groups: ["groupsOfDuplicates"], partials: ["partials"] },
		readFindings: (stderr) => findingsOfReport(stderr, REPORT),
	});
	const htmlPath = run.overview;
	if (htmlPath === null) throw new Error(`fixture: ${sheet} wrote no page — overviewPath was not passed to the rule`);
	keepHtml(sheet, variantOf(options), htmlPath);

	const executablePath = browserPath();
	const browser: Browser = await chromium.launch(executablePath === undefined ? { headless: true } : { headless: true, executablePath });
	const browserPage = await browser.newPage();
	const reportPage = createReportPage(browserPage, { screenshotsDir: ACCEPT_DIR });
	await reportPage.openReportPage(htmlPath);

	const totals = countersOfReport(run.stderr, REPORT);
	const counters: CliCounters = {
		findings: totals.findings,
		duplicates: totals.stated.duplicate ?? 0,
		groups: totals.stated.group ?? 0,
		partials: totals.stated.partial ?? 0,
		errors: totals.tiers.error ?? 0,
		warnings: totals.tiers.warning ?? 0,
		diff: totals.findings,
	};

	return {
		run,
		page: reportPage,
		report: {
			findings: findingsOfReport(run.stderr, REPORT),
			counters,
			pairs: pairsOfMarkdown(run.stderr),
			links: (a, b) => linksOfReport(run.stderr, REPORT, a, b),
		},
		catalog: run.catalog,
		overview: run.overview,
		close: async () => {
			await browser.close();
		},
	};
};
