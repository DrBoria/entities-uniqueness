// THE GROUP VIEW: one entity stands for a family of copies. The model reads the
// canonical entity the row names, the members the switcher offers and where the
// left side stays while the right column changes.

import { testIdSelector } from "@md-code/utils/tests";

import { numberOf, textOf, type ReportPage } from "@md-code/entities-uniqueness/tests/Model/page";
import type { FindingRow, FindingsModel } from "@md-code/entities-uniqueness/tests/Model/findings";
import type { PairLocation, PairPanelModel } from "@md-code/entities-uniqueness/tests/Model/pair-panel";

/** One member tab of a group's right-column switcher. */
export interface GroupMember {
	findingId: string;
	name: string;
	path: string;
	line: string;
	confidence: string;
}

/** The group view, as a test drives it. */
export interface FindingsGroupModel {
	/** The canonical entity the group row names, or `null` when it names none. */
	canonicalOf(row: FindingRow): Promise<string | null>;
	/** How many pairs the group row counts. */
	pairsOf(row: FindingRow): Promise<number | null>;
	/** The canonical entity the switcher is anchored to. */
	canonical(): Promise<string | null>;
	/** The members the switcher offers, in reading order. */
	members(): Promise<GroupMember[]>;
	/** Switch the right column to the member at a position. */
	selectMember(index: number): Promise<void>;
	/** Where the canonical side of the pair sits. */
	leftLocation(): Promise<PairLocation>;
	/** Whether the left side still sits where it was before a switch. */
	leftStaysCanonical(before: PairLocation): Promise<boolean>;
}

const pathOfMember = (member: string): string => (member.includes("#") ? member.slice(0, member.indexOf("#")) : "");

const nameOfMember = (member: string): string =>
	member.includes("#") ? member.slice(member.indexOf("#") + 1) : member;

const emptyToNull = (value: string | null): string | null => (value === null || value === "" ? null : value);

/** A model over the group view of one report page. */
export const createFindingsGroup = (
	report: ReportPage,
	findings: FindingsModel,
	pair: PairPanelModel,
): FindingsGroupModel => ({
	canonicalOf: async (row) => emptyToNull(await findings.rowAttribute(row, "canonical")),
	pairsOf: async (row) => {
		const value = await findings.rowAttribute(row, "pairs");

		return value === null ? null : numberOf(value);
	},
	canonical: async () => emptyToNull(await report.attribute("member-switcher", "data-canonical")),
	members: async () => {
		const members: GroupMember[] = [];
		for (const node of await report.find("member-switcher").locator(testIdSelector("member-tab")).all()) {
			const member = textOf(await node.getAttribute("data-member"));

			members.push({
				findingId: textOf(await node.getAttribute("data-finding-id")),
				name: nameOfMember(member),
				path: pathOfMember(member),
				line: textOf(await node.getAttribute("data-line")),
				confidence: textOf(await node.getAttribute("data-confidence")),
			});
		}

		return members;
	},
	selectMember: async (index) => {
		await report.find("member-switcher").locator(testIdSelector("member-tab")).nth(index).click();
		await report.page.waitForLoadState("load");
	},
	leftLocation: async () => pair.leftLocation(),
	leftStaysCanonical: async (before) => {
		const after = await pair.leftLocation();

		return after.path === before.path && after.line === before.line;
	},
});
