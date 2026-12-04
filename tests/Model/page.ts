// THE REPORT PAGE ITSELF: what every screen of the entities report shares — the
// tab strip, the header and the counters. A model speaks the report's vocabulary
// (its test ids and attributes), while the mechanics stay in `createPageModel`
// from `@md-code/utils/tests`.

import { createPageModel, type PageModel } from "@md-code/utils/tests";
import type { Page } from "playwright";

/** The three screens of the report, by the key the tab strip writes. */
export type ReportTab = "summary" | "folders" | "findings";

/** The counters across the top of the summary, by the key the page writes. */
export type CounterName = "findings" | "duplicates" | "groups" | "partials" | "errors" | "warnings" | "diff";

/** One entry of the tab strip. */
export interface ReportTabInfo {
	/** The route key: `summary`, `folders` or `findings`. */
	key: string;
	/** The label the reader sees. */
	label: string;
}

/** The run the page was written for, as the header states it. */
export interface ReportHeader {
	tool: string;
	version: string;
	files: number;
	entities: number;
}

/** Every counter of the summary, read from the page. */
export type CounterValues = Record<CounterName, number>;

/** The report page, as a fixture script drives it. */
export interface ReportPage extends PageModel {
	/** The underlying Playwright page, for selectors this model does not name. */
	readonly page: Page;
	/** Load the page and wait until its tab strip is on screen. */
	openReportPage(htmlPath: string): Promise<void>;
	/** Open one of the three screens and wait until the tab says it is active. */
	openTab(tab: ReportTab): Promise<void>;
	/** The key of the screen on screen, or `null` when none is marked. */
	activeTab(): Promise<string | null>;
	/** The tab strip, in reading order. */
	tabs(): Promise<ReportTabInfo[]>;
	/** One counter, as a number. */
	counter(name: CounterName): Promise<number>;
	/** Every counter of the summary, as one record. */
	counters(): Promise<CounterValues>;
	/** The tool, the version, the files and the entities of the run. */
	header(): Promise<ReportHeader>;
}

/** A counter attribute → a number; a missing value reads as zero. */
export const numberOf = (value: string | null): number => {
	const parsed = value === null ? Number.NaN : Number.parseInt(value, 10);

	return Number.isFinite(parsed) ? parsed : 0;
};

/** An attribute → text; a missing value reads as an empty string. */
export const textOf = (value: string | null): string => value ?? "";

/**
 * A model over one built report page. `screenshotsDir` is where `screenshot` writes.
 */
export const createReportPage = (page: Page, options: { screenshotsDir: string }): ReportPage => {
	const view = createPageModel(page, options);

	const report: ReportPage = {
		...view,
		page,
		openReportPage: async (htmlPath) => {
			await view.open(htmlPath);
			await view.waitFor("nav");
		},
		openTab: async (tab) => {
			await view.click(`tab-${tab}`);
			await page.locator(`[data-testid="tab-${tab}"][aria-selected="true"]`).waitFor({ state: "visible" });
		},
		activeTab: async () => {
			for (const tab of await report.tabs()) {
				if ((await view.attribute(`tab-${tab.key}`, "aria-selected")) === "true") return tab.key;
			}

			return null;
		},
		tabs: async () => {
			const tabs: ReportTabInfo[] = [];
			for (const node of await page.locator('[data-testid^="tab-"]').all()) {
				const key = textOf(await node.getAttribute("data-key"));
				if (key === "") continue;
				tabs.push({ key, label: (await node.innerText()).trim() });
			}

			return tabs;
		},
		counter: async (name) => numberOf(await view.attribute(`counter-${name}`, "data-value")),
		counters: async () => ({
			findings: await report.counter("findings"),
			duplicates: await report.counter("duplicates"),
			groups: await report.counter("groups"),
			partials: await report.counter("partials"),
			errors: await report.counter("errors"),
			warnings: await report.counter("warnings"),
			diff: await report.counter("diff"),
		}),
		header: async () => ({
			tool: textOf(await view.attribute("header", "data-tool")),
			version: textOf(await view.attribute("header", "data-version")),
			files: numberOf(await view.attribute("header", "data-files")),
			entities: numberOf(await view.attribute("header", "data-entities")),
		}),
	};

	return report;
};
