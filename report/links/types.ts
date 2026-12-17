import type { MemberLink, MemberLinkEnd } from "@md-code/sections/code-diff/model";

/** Which written range a mark anchors on: the name itself or the type after it. */
export type RibbonAnchor = "name" | "type";

/** The per-side details one row carries. `line` is the declaration line the normalizer reported. */
export interface RibbonSide {
	readonly name?: string;
	readonly type?: string;
	readonly line?: number;
}

/** One compared row: its name and what each side declared. */
export interface RibbonRow {
	readonly name: string;
	readonly left: RibbonSide | null;
	readonly right: RibbonSide | null;
}

/** One scored detail of a row. The splitter places it; it does not judge it. */
export interface RibbonSpec {
	/** Mark id — used in the connection id, never compared. */
	readonly fact: string;
	/** Which written range the mark anchors on. */
	readonly anchor: RibbonAnchor;
	/** Caption word the caller wants printed (`key`, `key type`). */
	readonly label: string;
	/** Agreement the decision scored: 1 = full, a fraction = partial. */
	readonly degree: number;
	/** Both sides declare the member; false = one side only (unique stub). */
	readonly shared: boolean;
}

/** The raw lines of one compared side, as the normalizer read them. */
export interface SourceSpan {
	readonly startLine?: number;
	readonly lines: readonly string[];
}

/**
 * The link end code-diff resolves into a ribbon anchor — the ribbon model's
 * own end, so a mark link and a member link can never drift apart.
 */
export type RibbonLinkEnd = MemberLinkEnd;

/**
 * The link shape every report hands to code-diff's `resolveLanes`: a member
 * link whose tone is always scored (`same` | `differs`) and always labelled.
 */
export type RibbonLink = MemberLink & {
	readonly label: string;
	readonly tone: "same" | "differs";
};

export interface RibbonColumns {
	readonly left?: string;
	readonly right?: string;
}

export interface Cursor {
	line: number;
	col: number;
}
