"use strict";

// One sheet of the reference fixtures, run for real: the rule over a copy of the
// sheet, the page it writes, and the page model that reads that page. A page test
// never starts ESLint itself — it asks for a fixture and then compares what the
// browser shows with the messages the SAME run printed.
//
// THE CLI SIDE IS THE ESLINT OUTPUT. The findings, their kinds and their scores
// are the messages of `eslint -f json`; the page's embedded payload and the
// tool's own markdown report are never a source of expectations.

import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser } from "playwright";
import { runReferenceSheet } from "@md-code/utils/testing/references";
import type { SheetMessage, SheetRun } from "@md-code/utils/testing/references";
import { parseGroupMessage, parseMessage } from "@md-code/sections/default/report/page-model/cli-message";
import { createReportPage, type ReportPage } from "@md-code/entities-uniqueness/tests/Model/page";
import { launchBrowser } from "@md-code/entities-uniqueness/tests/support/browser";

const PACKAGE_DIR = path.resolve(__dirname, "../..");
const REPOSITORY_DIR = path.resolve(PACKAGE_DIR, "../..");
const REFERENCE_FOLDER = path.join(PACKAGE_DIR, "tests/references");

/** Where every page test leaves its screenshots and its HTML pages. */
export const ACCEPT_DIR = path.join(REPOSITORY_DIR, "apps/Jabberwock/reports/accept");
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

/** One finding as the eslint message states it: the two sides, the kind and the score. */
export interface MessageFinding {
	/** The left side as the page names it: `path#name`. */
	readonly a: string;
	/** The right side's name (a message never places it). */
	readonly b: string;
	readonly kind: string;
	readonly confidence: number;
	/** 1 is a warning, 2 is an error. */
	readonly severity: 1 | 2;
	/** The tier the page prints for that severity. */
	readonly tier: "error" | "warning";
}

/** The findings the run's messages state, in message order. */
const findingsOf = (messages: readonly SheetMessage[]): readonly MessageFinding[] => {
	const out: MessageFinding[] = [];
	for (const message of messages) {
		const pair = parseMessage(message.message);
		if (pair !== null) {
			out.push({
				a: `${message.path}#${pair.left}`,
				b: pair.right,
				kind: message.messageId ?? pair.kind,
				confidence: pair.score,
				severity: message.severity,
				tier: message.severity === 2 ? "error" : "warning",
			});
			continue;
		}
		const group = parseGroupMessage(message.message, { path: message.path, line: message.line ?? 0 });
		const first = group?.members[0];
		if (group === null || first === undefined) continue;
		out.push({
			a: `${message.path}#${group.anchor.name}`,
			b: first.name,
			kind: "groupOfDuplicates",
			confidence: group.score,
			severity: message.severity,
			tier: message.severity === 2 ? "error" : "warning",
		});
	}

	return out;
};

// The page tests run the rule with a longer budget than the reference sheets: a
// fixture sheet is run twice (once per threshold, once for silence) and the
// first run also writes the HTML page.
const SHEET_TIMEOUT_MS = 180_000;

/** One fixture sheet: the run, the messages it printed, the page model and the browser. */
export type ReportFixture = {
	readonly run: SheetRun;
	/** The messages of this very run, in report order. */
	readonly messages: readonly SheetMessage[];
	/** The same messages taken apart: the two sides, the kind and the score. */
	readonly findings: readonly MessageFinding[];
	/** The page the run wrote, as the browser shows it. */
	readonly page: ReportPage;
	/** The page file the run wrote, kept beside the sheet's screenshots. */
	readonly overview: string;
	close(): Promise<void>;
};

/**
 * Run one reference sheet and open the page it wrote. The page is copied out
 * before the run folder is removed, so the browser and the returned messages come
 * from one and the same run.
 */
export const openReport = async (sheet: string, options?: Record<string, unknown>): Promise<ReportFixture> => {
	const workDir = mkdtempSync(path.join(tmpdir(), "md-code-entities-uniqueness-page-"));
	symlinkSync(path.join(PACKAGE_DIR, "..", "..", "node_modules"), path.join(workDir, "node_modules"), "dir");
	const htmlPath = path.join(workDir, "overview.html");

	let run: SheetRun;
	try {
		run = await runReferenceSheet({
			sheetDir: path.join(REFERENCE_FOLDER, sheet),
			workDir,
			eslintDir: path.join(PACKAGE_DIR, "node_modules/eslint"),
			configFile: path.join(PACKAGE_DIR, "tests/sheet-eslint.config.cjs"),
			ruleOptions: [{ overviewPath: "overview.html", ...(options ?? {}) }],
			patterns: ["."],
			ruleId: "md-code-entities/entities-uniqueness",
			timeoutMs: SHEET_TIMEOUT_MS,
			copyOut: [{ from: "overview.html", to: htmlPath }],
		});
	} catch (error) {
		rmSync(workDir, { recursive: true, force: true });
		throw error;
	}
	if (run.copiedOut["overview.html"] !== htmlPath) {
		rmSync(workDir, { recursive: true, force: true });
		throw new Error(`fixture: ${sheet} wrote no page: ${run.stderr.slice(-2_000)}`);
	}
	keepHtml(sheet, variantOf(options), htmlPath);

	const browser: Browser = await launchBrowser();
	const browserPage = await browser.newPage();
	const reportPage = createReportPage(browserPage, { screenshotsDir: ACCEPT_DIR });
	await reportPage.openReportPage(htmlPath);

	return {
		run,
		messages: run.messages,
		findings: findingsOf(run.messages),
		page: reportPage,
		overview: htmlPath,
		close: async () => {
			await browser.close();
			rmSync(workDir, { recursive: true, force: true });
		},
	};
};
