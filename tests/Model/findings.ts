// THE FINDINGS TABLE: one row per finding, the kind chips above it and the way
// into a pair. The model walks the pager itself, so a caller asks for "all rows"
// and gets all of them, whatever page the last click left behind.

import { testIdSelector } from "@md-code/utils/tests";
import type { Locator } from "playwright";

import { numberOf, textOf, type ReportPage } from "@md-code/entities-uniqueness/tests/Model/page";

/** The kind the page files a finding under. */
export type FindingKind = "duplicate" | "group" | "partial";
/** The two tiers a finding can carry. */
export type FindingTier = "error" | "warning";
/** The cell of a row a caller can read. */
export type FindingCell = "kind" | "a" | "b" | "confidence";

/** One row of the findings table, as the page states it. */
export interface FindingRow {
	id: string;
	a: string;
	b: string;
	kind: FindingKind;
	tier: FindingTier;
	confidence: string;
	topSignal?: string;
	groupId?: string;
	members?: number;
	pairs?: number;
	canonical?: string;
}

/** One kind chip: the filter above the table. */
export interface KindChip {
	kind: FindingKind | "all";
	count: number;
}

/** The findings table, as a test drives it. */
export interface FindingsModel {
	/** Every row of the table, across every page. */
	rows(): Promise<FindingRow[]>;
	/** The rows of one kind. */
	rowsOfKind(kind: FindingKind): Promise<FindingRow[]>;
	/** The row of the pair, or `null` when the table does not hold it. */
	row(a: string, b: string): Promise<FindingRow | null>;
	/** How many rows the table holds. */
	rowCount(): Promise<number>;
	/** Open the pair behind the row: a click on the row's diff cell. */
	clickRow(a: string, b: string): Promise<void>;
	/** The visible text of one cell of the row. */
	cell(row: FindingRow, column: FindingCell): Promise<string>;
	/** One `data-*` attribute of the row. */
	rowAttribute(row: FindingRow, name: "canonical" | "pairs" | "members"): Promise<string | null>;
	/** The kind chips, in reading order. */
	kindChips(): Promise<KindChip[]>;
	/** Press one kind chip. */
	openKind(kind: FindingKind | "all"): Promise<void>;
	/** Type into the text filter. */
	filter(text: string): Promise<void>;
}

const kindOf = (value: string | null): FindingKind =>
	value === "group" || value === "groupOfDuplicates"
		? "group"
		: value === "partial" || value === "duplicatedPart"
			? "partial"
			: "duplicate";

const tierOf = (value: string | null): FindingTier => (value === "warning" ? "warning" : "error");

const optionalNumber = (value: string | null): number | undefined => {
	if (value === null) return undefined;
	const parsed = Number.parseInt(value, 10);

	return Number.isFinite(parsed) ? parsed : undefined;
};

const optionalText = (value: string | null): string | undefined => value ?? undefined;

/** A model over the findings table of one report page. */
export const createFindings = (report: ReportPage): FindingsModel => {
	const rowNodes = (): Promise<Locator[]> => report.find("finding-row").all();

	const readRow = async (node: Locator): Promise<FindingRow> => ({
		id: textOf(await node.getAttribute("data-finding-id")),
		a: textOf(await node.getAttribute("data-a")),
		b: textOf(await node.getAttribute("data-b")),
		kind: kindOf(await node.getAttribute("data-kind")),
		tier: tierOf(await node.getAttribute("data-tier")),
		// The page prints the run's final score; the row carries it as `data-score`.
		confidence: textOf(await node.getAttribute("data-score")),
		topSignal: optionalText(await node.getAttribute("data-top-signal")),
		groupId: optionalText(await node.getAttribute("data-group-id")),
		members: optionalNumber(await node.getAttribute("data-members")),
		pairs: optionalNumber(await node.getAttribute("data-pairs")),
		canonical: optionalText(await node.getAttribute("data-canonical")),
	});

	const pagerState = async (): Promise<{ current: number; total: number }> => {
		const pager = report.find("pager");
		if ((await pager.count()) === 0) return { current: 1, total: 1 };

		return {
			current: numberOf(await pager.getAttribute("data-page")),
			total: Math.max(1, numberOf(await pager.getAttribute("data-pages"))),
		};
	};

	const step = async (direction: "prev" | "next"): Promise<boolean> => {
		const control = report.find(`pager-${direction}`);
		if ((await control.count()) === 0 || (await control.isDisabled())) return false;
		const before = await pagerState();
		await control.click();
		await report.page.waitForTimeout(50);

		return (await pagerState()).current !== before.current;
	};

	const rewind = async (): Promise<void> => {
		const { current } = await pagerState();
		for (let at = 1; at < current; at += 1) {
			if (!(await step("prev"))) return;
		}
	};

	const rowsOnPage = async (): Promise<FindingRow[]> => {
		const rows: FindingRow[] = [];
		for (const node of await rowNodes()) {
			rows.push(await readRow(node));
		}

		return rows;
	};

	const everyRow = async (): Promise<FindingRow[]> => {
		await rewind();
		const { total } = await pagerState();
		const rows: FindingRow[] = [];
		for (let at = 0; at < total; at += 1) {
			if (at > 0 && !(await step("next"))) break;
			rows.push(...(await rowsOnPage()));
		}

		return rows;
	};

	const rowNode = async (a: string, b: string): Promise<Locator | null> => {
		await rewind();
		const { total } = await pagerState();
		for (let at = 0; at < total; at += 1) {
			if (at > 0 && !(await step("next"))) return null;
			for (const node of await rowNodes()) {
				if ((await node.getAttribute("data-a")) === a && (await node.getAttribute("data-b")) === b) return node;
			}
		}

		return null;
	};

	return {
		rows: everyRow,
		rowsOfKind: async (kind) => (await everyRow()).filter((row) => row.kind === kind),
		row: async (a, b) => {
			const node = await rowNode(a, b);

			return node === null ? null : readRow(node);
		},
		rowCount: async () => (await everyRow()).length,
		clickRow: async (a, b) => {
			const node = await rowNode(a, b);
			if (node === null) throw new Error(`findings: no row for ${a} / ${b}`);
			await node.locator(testIdSelector("cell-diff")).click();
			await report.waitFor("pair-panel");
		},
		cell: async (row, column) => {
			const node = await rowNode(row.a, row.b);
			if (node === null) throw new Error(`findings: no row for ${row.a} / ${row.b}`);
			const testId = column === "confidence" ? "cell-score" : `cell-${column}`;

			return (await node.locator(testIdSelector(testId)).innerText()).trim();
		},
		rowAttribute: async (row, name) => {
			const node = await rowNode(row.a, row.b);
			if (node === null) throw new Error(`findings: no row for ${row.a} / ${row.b}`);

			return node.getAttribute(`data-${name}`);
		},
		kindChips: async () => {
			const chips: KindChip[] = [];
			for (const node of await report.find("kind-chip").all()) {
				const raw = await node.getAttribute("data-kind");

				chips.push({
					kind: raw === "all" ? "all" : kindOf(raw),
					count: numberOf(await node.getAttribute("data-count")),
				});
			}

			return chips;
		},
		openKind: async (kind) => {
			await report.page.locator(`${testIdSelector("kind-chip")}[data-kind="${kind}"]`).click();
			await report.page.waitForTimeout(50);
		},
		filter: async (text) => {
			await report.find("filter-text").fill(text);
			await report.page.waitForTimeout(50);
		},
	};
};
