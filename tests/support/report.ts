"use strict";

// THE CLI SIDE OF A FIXTURE: what a run PRINTS (its own markdown report on
// stderr) and what it WRITES (its catalog), read as plain data. Nothing here
// knows a page, a selector or playwright — the robot asks the page, this file
// asks the run, and the sheet runner holds the two answers against each other.
//
// THE REPORT IS THE CALLER'S. This tool owns its own headings, its own summary
// sentence and its own row kinds, so this file parses none of them by name: the
// `ReportFormat` a fixture passes names the sections and the totals sentence, and
// a row's kind is whatever the id in front of `:` says. A format a caller forgets
// yields no rows — a fixture must FAIL on a missing finding, never invent one.
//
// THE CATALOG IS ALSO THE CALLER'S. Groups and partials are stored under the key
// each run chose, so those keys arrive as arguments. An absent key reads as
// "nothing there": a fixture must FAIL on a missing group, not throw while
// looking for it.

import { posix } from "node:path";

/** One pair as a report's markdown table states it. */
export interface CliFinding {
	/** The left entity as `path#Name`. */
	a: string;
	/** The right entity as `path#Name`. */
	b: string;
	/** The declaration line of the left entity, when the table printed one. */
	line?: number;
	/** The kind the report's id states, as printed (`duplicate`, `part`, …). */
	kind: string;
	/** The section key the row was printed under. */
	tier: string;
	/** The confidence the table printed. */
	confidence: number;
	/** The dominating signal the table printed. */
	topSignal: string;
}

/** One semantic link as a report's `links …` line states it. */
export interface Link {
	/** The signal label the line printed (`Methods`, `Properties`, …). */
	signal: string;
	/** The word the link joins. */
	name: string;
	/** The left line, or null when the link has no written anchor. */
	aLine: number | null;
	/** The right line, or null when the link has no written anchor. */
	bLine: number | null;
}

/** The totals a run's summary sentence and tier sections imply. */
export interface ReportTotals {
	/** Every number the summary pattern names, by its group name. */
	stated: Record<string, number>;
	/** The rows the report's own counters add up to. */
	findings: number;
	/** Rows per section key. */
	tiers: Record<string, number>;
}

/** What one report folder holds: every row, split by kind and by section. */
export interface FolderCounts {
	count: number;
	kinds: Record<string, number>;
	tiers: Record<string, number>;
}

/** One group of duplicates from the catalog: its members, its pairs and their confidences. */
export interface GroupRow {
	name?: string;
	canonical?: string | null;
	members: string[];
	pairs: number;
	confidence: number[];
}

/** One part-duplicate from the catalog: the block, and the entity it is part of. */
export interface PartialRow {
	path: string;
	line: number;
	name: string;
	code: string;
	against?: { name: string; path: string; line: number };
}

/**
 * How one report writes its sections and its totals. A fixture passes its own:
 * `headings` maps a section key to the heading that opens it (the first match in
 * declaration order wins), and every named group in `summary` is one stated
 * number.
 */
export interface ReportFormat {
	headings: Readonly<Record<string, RegExp>>;
	summary: RegExp;
}

const isList = (value: unknown): value is unknown[] => Array.isArray(value);

const recordOf = (value: unknown): Record<string, unknown> | null =>
	typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const listOf = (value: unknown): unknown[] => (isList(value) ? value : []);

const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null);

const numberOf = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null;

// The first present key of `keys` that holds a list. A key that is present and EMPTY
// answers with that empty list: "this tool writes this key" beats "a later key
// might be non-empty".
const listIn = (catalog: unknown, keys: readonly string[]): unknown[] => {
	const record = recordOf(catalog);
	if (!record) return [];
	for (const key of keys) {
		const value = record[key];
		if (isList(value)) return value;
	}

	return [];
};

// A catalog side (a pair's end, a group member, a canonical) as one id: the id it
// already is, or the `path#name` an object-shaped side spells out.
const idOf = (value: unknown): string | null => {
	const text = textOf(value);
	if (text !== null) return text;
	const side = recordOf(value);
	if (!side) return null;
	const id = textOf(side.id);
	if (id !== null) return id;
	const name = textOf(side.name);
	const path = textOf(side.path) ?? textOf(side.sourceFile);
	if (name === null || path === null) return path ?? name;

	return `${path}#${name}`;
};

/** A catalog file's text, as an envelope the readers below accept. `null` is not JSON. */
export const catalogOf = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
};

/** The groups the catalog states, as rows: members, canonical, pair count and confidences. */
export const groupsOfCatalog = (catalog: unknown, keys: readonly string[]): GroupRow[] => {
	const rows: GroupRow[] = [];
	// One tool spells a folded pair as `[a, b]` and keeps the pair's confidence one
	// level up, on `matches`; another keeps whole pair records inline. The lookup
	// below lets a group row state its confidences either way.
	const sideKey = (value: unknown): string | null => {
		if (typeof value === "string") return value;
		const side = recordOf(value);
		if (side === null) return null;
		const path = textOf(side.sourceFile) ?? textOf(side.path);
		const name = textOf(side.name);
		if (path === null || name === null) return null;

		return `${path}#${name}`;
	};
	const confidenceByPair = new Map<string, number>();
	const matches = recordOf(catalog)?.matches;
	for (const raw of listOf(matches)) {
		const match = recordOf(raw);
		if (match === null) continue;
		const a = sideKey(match.a);
		const b = sideKey(match.b);
		const value = numberOf(match.confidence);
		if (a === null || b === null || value === null) continue;
		confidenceByPair.set(`${a}=>${b}`, value);
		confidenceByPair.set(`${b}=>${a}`, value);
	}
	for (const raw of listIn(catalog, keys)) {
		const group = recordOf(raw);
		if (!group) continue;
		// One tool spells the folded pairs `pairs`; another spells them `matches`:
		// both are one entry per pair of the group.
		const pairs = isList(group.pairs) ? group.pairs : listOf(group.matches);
		const confidence: number[] = [];
		for (const pair of pairs) {
			const record = recordOf(pair);
			const inline = numberOf(record?.confidence);
			if (inline !== null) {
				confidence.push(inline);
				continue;
			}
			const ends = Array.isArray(pair) ? pair.map((end) => sideKey(end)) : [];
			const key = ends.length === 2 && ends[0] !== null && ends[1] !== null ? `${ends[0]}=>${ends[1]}` : null;
			const known = key === null ? undefined : confidenceByPair.get(key);
			if (known !== undefined) confidence.push(known);
		}
		const members: string[] = [];
		for (const member of listOf(group.members)) {
			const id = idOf(member);
			if (id !== null) members.push(id);
		}
		rows.push({
			name: textOf(group.name) ?? undefined,
			canonical: idOf(group.canonical ?? group.canon),
			members,
			pairs: pairs.length,
			confidence,
		});
	}

	return rows;
};

/** The part-duplicates the catalog states, as rows: the block and what it could call. */
export const partialsOfCatalog = (catalog: unknown, keys: readonly string[]): PartialRow[] => {
	const rows: PartialRow[] = [];
	for (const raw of listIn(catalog, keys)) {
		const part = recordOf(raw);
		if (!part) continue;
		const against = recordOf(part.against);
		const suggestion = recordOf(listOf(part.suggestions)[0]);
		const target = against ?? suggestion;
		rows.push({
			path: textOf(part.path) ?? "",
			line: numberOf(part.line) ?? 1,
			name: textOf(part.name) ?? textOf(suggestion?.util) ?? "",
			code: textOf(part.code) ?? "",
			against: target
				? {
						name: textOf(target.name) ?? textOf(target.util) ?? "",
						path: textOf(target.path) ?? "",
						line: numberOf(target.line) ?? 1,
					}
				: undefined,
		});
	}

	return rows;
};

// A table cell without its markdown padding and backticks: ids and locations are
// printed as inline code, so the tick that makes a cell readable is not its value.
const cellOf = (cell: string): string => cell.trim().replace(/^`+/, "").replace(/`+$/, "").trim();

// `a.ts:12` → 12; anything else → undefined (the table prints a bare path when
// the entity has no line).
const lineOfCell = (cell: string): number | undefined => {
	const at = /:(\d+)\s*$/.exec(cell);
	if (at === null) return undefined;
	const value = Number.parseInt(at[1] ?? "", 10);

	return Number.isFinite(value) ? value : undefined;
};

// `path#Name` → `path`.
const pathOfEntity = (id: string): string => {
	const at = id.lastIndexOf("#");

	return at === -1 ? id : id.slice(0, at);
};

/**
 * Every pair the report's tier tables state, in reading order: the id column
 * carries the kind and both sides, the location column the left line, and the
 * section heading the tier.
 */
export const findingsOfReport = (stderr: string, format: ReportFormat): CliFinding[] => {
	const findings: CliFinding[] = [];
	const tiers = Object.keys(format.headings);
	let tier = tiers[0] ?? "";
	for (const line of stderr.split("\n")) {
		if (line.startsWith("## ")) {
			tier = "";
			for (const key of tiers) {
				const heading = format.headings[key];
				if (heading !== undefined && heading.test(line)) {
					tier = key;
					break;
				}
			}
			continue;
		}
		const cells = line.split("|").map(cellOf);
		// `| Id | Entity A | Location | Entity B | Location | Confidence | Top signal | Fix |`
		if (cells.length < 8) continue;
		const id = cells[1] ?? "";
		const arrow = id.indexOf("=>");
		const colon = id.indexOf(":");
		if (arrow === -1 || colon === -1) continue;
		const kind = id.slice(0, colon).trim();
		if (kind === "") continue;
		const a = id.slice(colon + 1, arrow).trim();
		const b = id.slice(arrow + 2).trim();
		if (a === "" || b === "") continue;
		const confidence = Number.parseFloat(cells[6] ?? "");
		const declared = lineOfCell(cells[2] ?? "");
		findings.push({
			a,
			b,
			...(declared === undefined ? {} : { line: declared }),
			kind,
			tier,
			confidence: Number.isFinite(confidence) ? confidence : 0,
			topSignal: cells[7] ?? "",
		});
	}

	return findings;
};

// One `name aLine↔bLine` item → a Link. A side without a written anchor prints
// the em dash and reads as null.
const itemOfLink = (signal: string, item: string): Link | null => {
	const text = item.trim();
	const space = text.lastIndexOf(" ");
	if (space <= 0) return null;
	const name = text.slice(0, space).trim();
	const ends = text.slice(space + 1).split("↔");
	const numberOfEnd = (value: string | undefined): number | null => {
		const parsed = Number.parseInt(value ?? "", 10);

		return Number.isFinite(parsed) ? parsed : null;
	};

	return { signal, name, aLine: numberOfEnd(ends[0]), bLine: numberOfEnd(ends[1]) };
};

// `Methods: get 2↔2, has 3↔3 · Properties: label 5↔5` → one Link per item.
const linksOfLine = (body: string): Link[] => {
	const links: Link[] = [];
	for (const group of body.split(" · ")) {
		const colon = group.indexOf(":");
		if (colon === -1) continue;
		const signal = group.slice(0, colon).trim();
		for (const item of group.slice(colon + 1).split(", ")) {
			const link = itemOfLink(signal, item);
			if (link !== null) links.push(link);
		}
	}

	return links;
};

// The `- **Name** — …` blocks of the report, in reading order: one per finding,
// carrying the `links …` line the block printed.
const blocksOfReport = (stderr: string): string[][] => {
	const blocks: string[][] = [];
	let current: string[] | null = null;
	for (const raw of stderr.split("\n")) {
		const line = raw.trimStart();
		if (line.startsWith("- **")) {
			if (current !== null) blocks.push(current);
			current = [line];
			continue;
		}
		if (current === null) continue;
		if (line === "" || line.startsWith("## ") || line.startsWith("### ")) {
			blocks.push(current);
			current = null;
			continue;
		}
		current.push(line);
	}
	if (current !== null) blocks.push(current);

	return blocks;
};

/**
 * The links the report printed for one pair: the `links …` line of the pair's
 * block, parsed back into rows. An empty answer means the block printed none.
 */
export const linksOfReport = (stderr: string, format: ReportFormat, a: string, b: string): Link[] => {
	const at = findingsOfReport(stderr, format).findIndex((finding) => finding.a === a && finding.b === b);
	if (at === -1) return [];
	const block = blocksOfReport(stderr)[at];
	if (block === undefined) return [];
	const line = block.find((entry) => entry.startsWith("links  "));
	if (line === undefined) return [];

	return linksOfLine(line.slice("links  ".length));
};

/** The totals the report itself states: its summary sentence and its sections. */
export const countersOfReport = (stderr: string, format: ReportFormat): ReportTotals => {
	const stated: Record<string, number> = {};
	const summary = format.summary.exec(stderr);
	if (summary !== null) {
		for (const [key, value] of Object.entries(summary.groups ?? {})) {
			const parsed = Number.parseInt(value, 10);
			if (Number.isFinite(parsed)) stated[key] = parsed;
		}
	}
	const tiers: Record<string, number> = {};
	for (const finding of findingsOfReport(stderr, format)) {
		tiers[finding.tier] = (tiers[finding.tier] ?? 0) + 1;
	}
	const findings = Object.values(stated).reduce((sum, value) => sum + value, 0);

	return { stated, findings, tiers };
};

/** The report's findings rolled up per folder: `dirname` of the left side, POSIX. */
export const byFolder = (findings: readonly CliFinding[]): Map<string, FolderCounts> => {
	const folders = new Map<string, FolderCounts>();
	for (const finding of findings) {
		const folder = posix.dirname(pathOfEntity(finding.a));
		const counts = folders.get(folder) ?? { count: 0, kinds: {}, tiers: {} };
		counts.count += 1;
		counts.kinds[finding.kind] = (counts.kinds[finding.kind] ?? 0) + 1;
		counts.tiers[finding.tier] = (counts.tiers[finding.tier] ?? 0) + 1;
		folders.set(folder, counts);
	}

	return folders;
};

/** The pairs of a report's markdown table: `a`, `b`, confidence and the top signal. */
export const pairsOfMarkdown = (stderr: string): { a: string; b: string; confidence: string; topSignal: string }[] => {
	const pairs: { a: string; b: string; confidence: string; topSignal: string }[] = [];
	for (const line of stderr.split("\n")) {
		const cells = line.split("|").map(cellOf);
		// `| Id | Entity A | Location | Entity B | Location | Confidence | Top signal | Fix |`
		if (cells.length < 8) continue;
		const id = cells[1] ?? "";
		const arrow = id.indexOf("=>");
		if (arrow === -1) continue;
		// The id is `<kind>:path#Name=>path#Name`: the kind is the report's business,
		// the two entities are the pair.
		const a = id
			.slice(0, arrow)
			.replace(/^[A-Za-z]+:/, "")
			.trim();
		const b = id.slice(arrow + 2).trim();
		if (a === "" || b === "") continue;
		pairs.push({ a, b, confidence: cells[6] ?? "", topSignal: cells[7] ?? "" });
	}

	return pairs;
};

// The identifier a shared-method token starts with: `get`, from `get(string): T` and
// from `get`.
const IDENTIFIER = /^[A-Za-z_$][\w$]*/;

/** The names a pair's CLI block compares: `shared  a, b` and `≡ a(…)  ↔  a(…)` rows. */
export const sharedNames = (block: string): string[] => {
	const names = new Set<string>();
	for (const raw of block.split("\n")) {
		const line = raw.trim();
		if (line === "shared" || line.startsWith("shared ")) {
			for (const token of line.slice("shared".length).split(",")) {
				const name = IDENTIFIER.exec(token.trim())?.[0];
				if (name) names.add(name);
			}
		} else if (line.startsWith("≡ ") || line.startsWith("≠ ")) {
			// One signature row: `≡ get(string): T  ↔  get(string): T` (or `≠` when the
			// signatures differ). Both sides name the same method, so the name is the
			// identifier before the first `(`.
			for (const side of line.slice(2).split("↔")) {
				const name = IDENTIFIER.exec(side.trim())?.[0];
				if (name) names.add(name);
			}
		}
	}

	return Array.from(names);
};
