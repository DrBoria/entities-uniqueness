/**
 * ── RIBBON LINKS ───────────────────────────────────────────────────────────
 *
 * The bridge between a scored DETAIL (this name, this type, this degree) and the
 * ribbon the board draws: one link per detail, each anchored on the exact range
 * the detail was scored on. Pure text work — it reads raw source lines, finds the
 * key it was given and the value after that key's colon, and reports offsets.
 * No DOM, no colour, no knowledge of WHO scored the detail.
 */
import { offsetAfterKey } from "@md-code/utils/text";
import type { Cursor, RibbonColumns, RibbonLink, RibbonLinkEnd, RibbonRow, RibbonSide, RibbonSpec, SourceSpan } from "./types";

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Find an object entry's key at or after the cursor in the raw (span-relative)
 *  lines; return the position JUST AFTER its colon — the value lives there,
 *  not at the key itself. Generic: any keyed entry, any span. */
export const findKeyColon = (
	key: string,
	lines: readonly string[],
	cursor: Cursor,
): { line: number; col: number } | null => {
	for (let index = cursor.line; index < lines.length; index += 1) {
		const text = lines[index] ?? "";
		const offset = index === cursor.line ? cursor.col : 0;
		const colon = offsetAfterKey(key, text.slice(offset));

		if (colon !== null) return { line: index, col: offset + colon };
	}

	return null;
};

const spanLine = (span: SourceSpan | null | undefined, line: number): string | null => {
	if (!span || !Array.isArray(span.lines)) return null;
	const text = span.lines[line - (span.startLine ?? 1)];

	return typeof text === "string" ? text : null;
};

const anchorLine = (side: RibbonSide, span: SourceSpan | null | undefined): number | null => {
	if (!span || !Array.isArray(span.lines)) return side.line ?? null;
	if (side.line !== undefined && spanLine(span, side.line) !== null) return side.line;
	const name = String(side.name ?? "");
	if (name === "") return side.line ?? null;
	const startLine = span.startLine ?? 1;
	for (let index = 0; index < span.lines.length; index += 1) {
		const text = span.lines[index];

		if (typeof text === "string" && offsetAfterKey(name, text) !== null) return startLine + index;
	}

	return side.line ?? null;
};

const nameRange = (name: string, line: string): { from: number; to: number } | null => {
	if (!name) return null;
	const quoted = RegExp(`(["'])${escapeRegExp(name)}\\1`).exec(line);

	if (quoted) return { from: quoted.index + 1, to: quoted.index + 1 + name.length };
	const bare = RegExp(`(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`).exec(line);

	return bare ? { from: bare.index, to: bare.index + name.length } : null;
};

const valueRange = (key: string, value: string, line: string): { from: number; to: number } | null => {
	const colon = offsetAfterKey(key, line);
	if (colon === null) return null;
	const rest = line.slice(colon);
	const start = colon + (rest.length - rest.trimStart().length);
	const wanted = String(value ?? "").trim();

	if (wanted) {
		const found = line.indexOf(wanted, start);

		if (found >= 0) return { from: found, to: found + wanted.length };
	}

	const trimmed = line.slice(start).replace(/[\s,;]+$/, "");

	return trimmed === "" ? null : { from: start, to: start + trimmed.length };
};

const ribbonRange = (
	side: RibbonSide,
	spec: RibbonSpec,
	rowName: string,
	span: SourceSpan | null | undefined,
): { line: number; from: number; to: number } | null => {
	const line = anchorLine(side, span);
	if (line === null) return null;
	const text = spanLine(span, line);
	if (text === null) return null;
	const range =
		spec.anchor === "type"
			? valueRange(String(side.name ?? rowName), String(side.type ?? ""), text)
			: nameRange(String(side.name ?? rowName), text);

	return range === null ? null : { line, from: range.from, to: range.to };
};

const captionOf = (spec: RibbonSpec): string =>
	spec.degree >= 1 ? spec.label : `${spec.label} · ${Math.round(spec.degree * 100)}%`;

const endOf = (
	side: RibbonSide | null,
	spec: RibbonSpec,
	rowName: string,
	span: SourceSpan | null | undefined,
): RibbonLinkEnd | null => {
	if (!side) return null;
	const anchor = spec.anchor === "type" ? String(side.type ?? "") : String(side.name ?? "");
	const name = anchor === "" ? String(side.name ?? rowName) : anchor;
	const range = ribbonRange(side, spec, rowName, span);
	const line = range === null ? side.line : range.line;

	return {
		name,
		key: `${spec.fact}:${rowName}`,
		...(line === undefined ? {} : { line }),
		...(range === null ? {} : { from: range.from, to: range.to }),
	};
};

/**
 * One link per DETAIL of a row, each anchored on the exact range the detail was
 * scored on. Name and type are separate links with separate degrees, so a
 * partial duplicate shows WHICH detail is partial — and the detail that agrees
 * fully prints no percent of its own.
 *
 * A one-sided member keeps only the end it owns; the absent side stays null so
 * code-diff draws a stub instead of borrowing the present end's anchor.
 */
export const ribbonLinks = (
	row: RibbonRow,
	specs: readonly RibbonSpec[],
	spans: { readonly left?: SourceSpan | null; readonly right?: SourceSpan | null } = {},
	columns: RibbonColumns = {},
): RibbonLink[] => {
	const leftColumn = columns.left ?? "0";
	const rightColumn = columns.right ?? "1";
	const links: RibbonLink[] = [];

	for (const spec of specs) {
		const left = endOf(row.left, spec, row.name, spans.left);
		const right = endOf(row.right, spec, row.name, spans.right);

		if (left === null && right === null) continue;

		links.push({
			connectionId: `same:${spec.fact}:${row.name}`,
			label: spec.shared ? captionOf(spec) : spec.label,
			tone: spec.shared ? "same" : "differs",
			leftColumn,
			rightColumn,
			left,
			right,
		});
	}

	return links;
};
