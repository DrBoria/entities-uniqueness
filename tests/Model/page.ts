// The page model of the EU report: opens one HTML report in Chromium and hands
// the shared report robot the test ids and data attributes the EU page writes.

import { chromium } from "playwright";

import { REPORT_ATTRS, REPORT_COUNTER_KEYS, REPORT_TABS, REPORT_TEST_IDS } from "@md-code/entities-uniqueness/report/page";
import { createPageModel, createReportRobot } from "@md-code/utils/testing";
import type { PageModel, ReportRobot, RobotVocabulary } from "@md-code/utils/testing";

/** The vocabulary the EU report page writes: its test ids, attributes, tabs and counters. */
export const REPORT_VOCABULARY: RobotVocabulary = {
	testIds: REPORT_TEST_IDS,
	attrs: REPORT_ATTRS,
	tabs: REPORT_TABS,
	counters: REPORT_COUNTER_KEYS,
};

/** One open report page: its robot model and the way to close the browser. */
export interface OpenReportPage {
	readonly robot: ReportRobot;
	readonly model: PageModel;
	readonly close: () => Promise<void>;
}

/** Launch Chromium, open one report HTML file and return its robot model. */
export const openReportPage = async (htmlPath: string, screenshotsDir: string): Promise<OpenReportPage> => {
	const browser = await chromium.launch({ headless: true });
	const page = await browser.newPage();
	const pageModel = createPageModel(page, { screenshotsDir });
	const robot = createReportRobot(pageModel, REPORT_VOCABULARY);
	await robot.open(htmlPath);
	return {
		robot,
		model: pageModel,
		close: async () => {
			await robot.close();
			await browser.close();
		},
	};
};
