"use strict";

// packages/entities-uniqueness/index/spec.ts — the key declaration of the PostingCSR
// and EdgeCSR of the EU namespace (§1.2, `index/spec.ts`).
//
// The keys are declared here as the contract of what the matcher reads and what
// the postings contain: one entry per key shape, with the category it answers to.
// The member kinds come from the entity codec's shape (§2.6 the entity row):
//   member — the property or method name of an entity;
//   inherit — the base type a type/class extends or implements.

/** The category a key answers to (§4.1–4.4). */
export type EuSpecCategory = "member" | "inherit";

/** One declared key shape: the category and the field name of the matcher. */
export interface EuKeySpec {
	readonly category: EuSpecCategory;
	readonly field: string;
}

/**
 * The key specs of the EU namespace.
 */
export const EU_KEY_SPEC: Readonly<Record<EuSpecCategory, readonly EuKeySpec[]>> = {
	member: [
		{ category: "member", field: "prop" },
		{ category: "member", field: "method" },
	],
	inherit: [{ category: "inherit", field: "base" }],
};

/** The key prefixes in their document form (§5). */
export const KEY_PREFIX: Readonly<Record<EuSpecCategory, string>> = {
	member: "eu:member",
	inherit: "eu:inherit",
};