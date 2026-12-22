// The pair panel model: opens a finding row's diff and drives the open panel.

import type { Locator } from "playwright";

import type { PageModel, ReportRobot, RobotFindingRow, RobotPair } from "@md-code/utils/testing";

/** The first item that matches, or a failure naming what was missing. */
const firstWhere = async <Item>(
	items: readonly Item[],
	matches: (item: Item) => Promise<boolean>,
	missing: string,
): Promise<Item> => {
	for (const item of items) {
		if (await matches(item)) return item;
	}

	throw new Error(missing);
};

/** The row with the given two sides; returns to the Findings tab when needed. */
const rowLocatorOf = async (model: PageModel, row: RobotFindingRow): Promise<Locator> => {
	let rows = await model.findAll("finding-row");
	if (rows.length === 0) {
		await model.click("tab-findings");
		rows = await model.findAll("finding-row");
	}

	return firstWhere(
		rows,
		async (locator) => {
			const [a, b] = await Promise.all([locator.getAttribute("data-a"), locator.getAttribute("data-b")]);
			return a === row.a && b === row.b;
		},
		`no finding row with a=${row.a} b=${row.b}`,
	);
};

/** Optionally act, then wait for the open panel and read it in full. */
const readOpenPanel = async (
	robot: ReportRobot,
	model: PageModel,
	action?: () => Promise<void>,
): Promise<RobotPair> => {
	if (action !== undefined) await action();
	await model.waitFor("pair-panel", "visible");
	return robot.pair.read();
};

/** Open the pair of one finding row and read the panel. */
export const readPairPanel = async (
	robot: ReportRobot,
	model: PageModel,
	row: RobotFindingRow,
): Promise<RobotPair> =>
	readOpenPanel(robot, model, async () => {
		const target = await rowLocatorOf(model, row);
		await target.locator('[data-testid="cell-diff"] a').first().click();
	});

/** Select one member of the open group's switcher and read the panel again. */
export const selectGroupMember = async (options: {
	readonly robot: ReportRobot;
	readonly model: PageModel;
	readonly memberId: string;
}): Promise<RobotPair> => {
	const { robot, model, memberId } = options;
	const tabs = await model.findAll("member-tab");
	const tab = await firstWhere(
		tabs,
		async (item) => (await item.getAttribute("data-member")) === memberId,
		`no member tab with data-member=${memberId}`,
	);
	await tab.click();
	return readOpenPanel(robot, model);
};

/** The line number printed at the end of a location text (`… path:12`), or 0. */
export const lineOfLocation = (text: string): number => {
	const match = /:(\d+)\s*$/.exec(text.trim());
	return match === null ? 0 : Number(match[1]);
};

/** The highlighted marks a reader sees in the open pair panel. */
export const readHighlights = async (robot: ReportRobot): Promise<number> => robot.pair.highlighted();
