import type { MemberLink, MemberLinkEnd } from "@md-code/sections/code-diff/model";

/** Which written range a fact anchors on: the name itself or the type after it. */
export type FactAnchor = "name" | "type";

/**
 * The per-side facts a row carries. `line` is the declaration line the parser
 *  reported (absolute in the file the span was read from).
 */
export interface FactSide {
	readonly name?: string;
	readonly type?: string;
	readonly line?: number;
}

/** One compared row: its name and what each side declared. */
export interface FactRow {
	readonly name: string;
	readonly left: FactSide | null;
	readonly right: FactSide | null;
}

/** One scored fact of a row. The splitter places it; it does not judge it. */
export interface FactSpec {
	/** Fact id — used in the connection id, never compared. */
	readonly fact: string;
	/** Which written range the fact anchors on. */
	readonly anchor: FactAnchor;
	/** Caption word the caller wants printed (`key`, `key type`). */
	readonly label: string;
	/** Agreement the decision scored: 1 = full, a fraction = partial. */
	readonly degree: number;
	/** Both sides declare the member; false = one side only (unique stub). */
	readonly shared: boolean;
}

/** The raw lines of one compared side, as the report read them. */
export interface SourceSpan {
	readonly startLine?: number;
	readonly lines: readonly string[];
}

/**
 * The link end code-diff resolves into a ribbon anchor — the ribbon model's
 *  own end, so a fact link and a member link can never drift apart.
 */
export type FactLinkEnd = MemberLinkEnd;
/**
 * The link shape every report hands to code-diff's `resolveLanes`: a member
 *  link whose tone is always scored (`same` | `differs`) and always labelled.
 */
export type FactLink = MemberLink & {
	readonly label: string;
	readonly tone: "same" | "differs";
};

export interface FactColumns {
	readonly left?: string;
	readonly right?: string;
}

export interface Cursor {
	line: number;
	col: number;
}
