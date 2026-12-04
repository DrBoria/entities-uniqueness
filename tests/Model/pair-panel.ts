// THE PAIR PANEL: the sentence and the CLI block of one opened pair, the signal
// modes of its board and the ribbons the board drew. The model reads the lanes
// from `pair-connections` — the board's own hidden list — instead of measuring
// the arcs on screen.

import { testIdSelector } from "@md-code/utils/tests";
import type { Locator } from "playwright";

import { textOf, type ReportPage } from "@md-code/entities-uniqueness/tests/Model/page";

/** One end of a ribbon: the names it holds and the lines they sit on. */
export interface RibbonEnd {
	name: string;
	line: string;
}

/** One drawn ribbon of the pair board. */
export interface Ribbon {
	id: string;
	tone: string;
	a: RibbonEnd[];
	b: RibbonEnd[];
	label?: string;
}

/** Where one side of the pair sits in its file. */
export interface PairLocation {
	path: string;
	line: string;
}

/** The pair panel, as a test drives it. */
export interface PairPanelModel {
	/** The verdict sentence of the pair. */
	message(): Promise<string>;
	/** The pair's own CLI block, as the report copies it. */
	cliText(): Promise<string>;
	/** Every signal mode the board offers, in the tab strip's order. */
	modes(): Promise<string[]>;
	/** Switch the board to one signal mode. */
	openMode(signal: string): Promise<void>;
	/** The mode the board is showing, or `null` when no mode is pressed. */
	activeMode(): Promise<string | null>;
	/** Every ribbon the board drew, in drawing order. */
	ribbons(): Promise<Ribbon[]>;
	/** How many ribbon paths the board painted. */
	drawnArcs(): Promise<number>;
	/** The ribbon names of one tone. */
	namesOfTone(tone: string): Promise<string[]>;
	/** Where the left side of the pair is. */
	leftLocation(): Promise<PairLocation>;
	/** Where the right side of the pair is. */
	rightLocation(): Promise<PairLocation>;
}

// A glued ribbon holds several names and several lines in two `;`-joined
// attributes, so its ends are parallel arrays: the shorter one is padded, never
// truncated.
const sides = (names: string, lines: string): RibbonEnd[] => {
	const split = (value: string): string[] => (value === "" ? [] : value.split(";").map((part) => part.trim()));
	const nameParts = split(names);
	const lineParts = split(lines);
	const ends: RibbonEnd[] = [];
	for (let at = 0; at < Math.max(nameParts.length, lineParts.length); at += 1) {
		ends.push({ name: nameParts[at] ?? "", line: lineParts[at] ?? "" });
	}

	return ends;
};

const readRibbon = async (node: Locator): Promise<Ribbon> => ({
	id: textOf(await node.getAttribute("data-ribbon-id")),
	tone: textOf(await node.getAttribute("data-tone")),
	a: sides(textOf(await node.getAttribute("data-a-name")), textOf(await node.getAttribute("data-a-line"))),
	b: sides(textOf(await node.getAttribute("data-b-name")), textOf(await node.getAttribute("data-b-line"))),
	label: textOf(await node.getAttribute("data-label")),
});

const readLocation = async (node: Locator): Promise<PairLocation> => ({
	path: textOf(await node.getAttribute("data-path")),
	line: textOf(await node.getAttribute("data-line")),
});

/** A model over the pair panel of one report page. */
export const createPairPanel = (report: ReportPage): PairPanelModel => {
	const panel = report;
	const ribbons = async (): Promise<Ribbon[]> => {
		const found: Ribbon[] = [];
		for (const node of await panel.find("pair-connections").locator("li").all()) {
			found.push(await readRibbon(node));
		}

		return found;
	};

	return {
		message: async () => (await panel.find("pair-message").innerText()).trim(),
		cliText: async () => (await panel.find("pair-cli").innerText()).trim(),
		modes: async () => {
			const keys: string[] = [];
			for (const node of await panel.page.locator('[data-testid^="mode-"]').all()) {
				const testId = textOf(await node.getAttribute("data-testid"));
				if (testId.startsWith("mode-")) keys.push(testId.slice("mode-".length));
			}

			return keys;
		},
		openMode: async (signal) => {
			await panel.page.locator(testIdSelector(`mode-${signal}`)).click();
			await panel.page
				.locator(`${testIdSelector(`mode-${signal}`)}[aria-pressed="true"]`)
				.waitFor({ state: "visible" });
		},
		activeMode: async () => {
			const pressed = panel.page.locator('[data-testid^="mode-"][aria-pressed="true"]');
			const testId = textOf(await pressed.first().getAttribute("data-testid"));

			return testId.startsWith("mode-") ? testId.slice("mode-".length) : null;
		},
		ribbons,
		drawnArcs: async () => panel.page.locator("[data-ribbon-path]").count(),
		namesOfTone: async (tone) => {
			const names: string[] = [];
			for (const ribbon of await ribbons()) {
				if (ribbon.tone !== tone) continue;
				names.push(...ribbon.a.map((end) => end.name), ...ribbon.b.map((end) => end.name));
			}

			return names.filter((name) => name !== "");
		},
		leftLocation: async () => readLocation(panel.find("pair-loc-a")),
		rightLocation: async () => readLocation(panel.find("pair-loc-b")),
	};
};
