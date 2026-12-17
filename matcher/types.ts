"use strict";

// ── WHAT A MATCHER READS, AND WHAT IT HANDS THE ENGINE ─────────────────────
//
// The entity a normalizer produced (only the fields the evidence compares), and
// the one helper every matcher uses to turn a comparison into an `Observation`.
// A matcher never scores anything: it says WHAT was compared and how it ended,
// and the generic engine turns the list into similarity, volume and a verdict.

import type { EvidenceState, Observation } from "@md-code/utils/evidence/scoring";

import { EVIDENCE_STATE } from "@md-code/entities-uniqueness/constants";

/**
 * The declaration a type node names, as an OPAQUE token: a hash of the declaring
 * file and the declaration's start offset. The pair still names exactly one
 * declaration (so `import`-aliased and re-exported references collapse), but no
 * machine path it was produced under ever enters the stored form.
 */
export type TypeIdentity = { readonly id: string };

/** One declared property of an entity. */
export interface PropertyLike {
	readonly name?: string;
	readonly type?: string;
	/** The declaration the property's TYPE names, when it is outside the entity. */
	readonly typeIdentity?: TypeIdentity | null;
	readonly readonly?: boolean;
	readonly static?: boolean;
	readonly private?: boolean;
	readonly optional?: boolean;
	readonly line?: number;
}

/** One declared method of an entity. */
export interface MethodLike {
	readonly name?: string;
	readonly params?: readonly unknown[];
	readonly paramTypes?: readonly unknown[];
	readonly returnType?: string;
	readonly line?: number;
}

/** A value-tree node, as the normalizer writes it. */
export interface ValueNode {
	readonly kind?: string;
	readonly value?: unknown;
	readonly text?: string;
	readonly items?: readonly ValueNode[];
	readonly entries?: Readonly<Record<string, ValueNode>>;
}

/** The entity a comparison reads; everything else it carries is not evidence. */
export interface EntityLike {
	readonly id?: string;
	readonly name?: string;
	readonly kind?: string;
	readonly sourceFile?: string;
	readonly path?: string;
	readonly line?: number;
	readonly endLine?: number;
	readonly properties?: readonly PropertyLike[];
	readonly methods?: readonly MethodLike[];
	readonly extends?: unknown;
	readonly implements?: unknown;
	readonly aliasOf?: string | null;
	readonly values?: readonly unknown[];
	readonly valueTree?: ValueNode | null;
	readonly storeModel?: boolean;
	readonly generated?: boolean;
	readonly modelName?: string | null;
	readonly framework?: string | null;
	readonly resolvedDeclaration?: TypeIdentity | null;
	readonly imports?: readonly string[];
	readonly [key: string]: unknown;
}

/** The states that carry a number; the others are an attempt without a verdict. */
const SCORED_STATES: readonly string[] = Object.freeze([
	EVIDENCE_STATE.Match,
	EVIDENCE_STATE.Mismatch,
	EVIDENCE_STATE.Partial,
]);

/** One comparison as the engine reads it: a state, and a number only when scored. */
const observed = (
	category: string,
	rule: string,
	state: EvidenceState,
	x: number,
	correlationKey?: string,
	at?: number,
): Observation => {
	const base = { category, rule, state, ...(correlationKey === undefined ? {} : { correlationKey }), ...(at === undefined ? {} : { at }) };

	return SCORED_STATES.includes(state) ? { ...base, x } : base;
};

/** `match`, or nothing at all: the answer for a rule that has no item to report. */
const matched = (category: string, rule: string, correlationKey?: string, x = 1): Observation =>
	observed(category, rule, EVIDENCE_STATE.Match, x, correlationKey);

export { matched, observed, SCORED_STATES };
