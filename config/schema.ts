"use strict";

// packages/entities-uniqueness/config/schema.ts — the product's own identity, its
// option surface and the JSON Schema that ESLint validates (meta.schema, §1.4).
//
// EU is the entities-uniqueness product: it compares the MEMBERS of classes and
// objects — methods and their properties, signatures, inheritance and values —
// and gives a similarity score against a threshold (§5 "Example 3 (EU)"). Its
// surface is the policy of the pair: the base weights of the four categories,
// the rule weights, the threshold and the evidence confidence — the numbers the
// document sets in §5 Example 3 (EU).
// No node-kind list lives here and no path/glob/extension list lives here (§1.3).

import { SCORING_VERSION } from "@md-code/utils/evidence/scoring";
import type { ConfidenceConf } from "@md-code/utils/evidence/scoring";
import type { Rule } from "eslint";
import type { NormalizedPieceSourceKind } from "@md-code/eslint-plugin/rule/types";

/** The namespace of the product under which records, postings and hashes live. */
export const EU_NAMESPACE = "eu";

/** The id of the product's rule inside the plugin. */
export const EU_RULE_ID = "entities-uniqueness";

/** The four comparison categories of EU (§5 Example 3 (EU), the evidence table). */
export const EU_CATEGORIES = ["methods", "signature", "inheritance", "values"] as const;
export type EuCategory = (typeof EU_CATEGORIES)[number];

/** The policy of a pair: the base category weights, the rule weights, the one threshold the score is read against and the confidence. */
export interface EuPolicy {
	readonly weights: Readonly<Record<EuCategory, number>>;
	/** Rule name -> weight, used as both scoreWeight and evidenceWeight (§5.0); missing rules default to 1. */
	readonly ruleWeights: Readonly<Record<string, number>>;
	/** The score a pair has to reach to be a finding; a finding is always an error. */
	readonly threshold: number;
	readonly confidence: ConfidenceConf;
	/** Smallest partial duplicate in normal-form nodes (§6 item 11). */
	readonly minPartSize: number;
	/** Minimum Jaccard containment of the records' non-stop key sets for pair selection (§2.4). */
	readonly containmentThreshold: number;
}

/**
 * The default policy — the document's own numbers (§5 Example 3: methods 0.45,
 * signature 0.35, inheritance 0.10, values 0.10, threshold 0.504;
 * ConfidenceConf { alpha: 2, beta: 1, m: 2.0, penaltyExponent: 1.0, decay: 0.5 }).
 * Rule weights are not listed here: every rule defaults to 1 via the
 * `config.ruleWeights[rule] ?? 1` lookup in the decision-maker, and a run
 * overrides them through its options.
 */
export const EU_DEFAULT_POLICY: EuPolicy = {
	weights: { methods: 0.45, signature: 0.35, inheritance: 0.1, values: 0.1 },
	ruleWeights: {},
	threshold: 0.504,
	confidence: { alpha: 2, beta: 1, m: 2.0, penaltyExponent: 1.0, decay: 0.5 },
	minPartSize: 3,
	// Pair selection (Jaccard containment, §2.4): measured on the Jabberwock
	// corpus, the lowest engine-positive pair is 0.4059; the lowest pair a sheet
	// requires is `Duplicates/groupOfDuplicates/methods` at 0.25 (1/4). 0.24 keeps
	// the hundredth margin below it: every positive stays, 23 288 of 96 264
	// loosest pairs are selected (a containment-coefficient threshold that keeps
	// the positives, 0.49, would select 42 316).
	containmentThreshold: 0.24,
};

/**
 * The key shapes of the index specification: the key families the document
 * names for the EU stream (§2.5, §3.1: `eu:member:prop:*`, `eu:inherit:Error`)
 * — the data the L2 layer is hashed over. No node kind is listed: the `<name>`
 * part of a key comes from the parser's vocabulary through the parser itself
 * (§1.3).
 */
export const EU_CONFIG_KEYS: readonly string[] = ["eu:member:prop", "eu:inherit"];

/** The source kinds the EU tap reads (§2.6 "What the products read"): entities only. */
export const EU_READS: readonly NormalizedPieceSourceKind[] = ["entity"];

/**
 * The config a product run carries (`NormalizerTap` / `SagaRulePlugin` generic
 * `TConfig`): the policy of the pair plus the run constants the layer hashes are
 * computed over (layers.ts, §3.1). The version numbers are the product's own —
 * they say which normalizer, which index specification, which matchers and
 * which policy the hashes were taken with.
 */
export interface EuConfig extends EuPolicy {
	readonly normalizeVersion: number;
	readonly framework: string;
	readonly capabilities: readonly string[];
	readonly indexSpecVersion: number;
	readonly dfEpoch: number;
	readonly matchVersion: number;
	readonly filters: readonly string[];
	readonly ignoredMembers: readonly string[];
	/** Path globs (§5 known duplicates): a pair of files on two DIFFERENT globs is a declared pair and the known-duplicates filter refuses it. */
	readonly knownDuplicates: readonly string[];
	/**
	 * Canonical reference folder(s), root-relative POSIX keys (§2.4 orientation):
	 * the canonical code a duplicate is measured against. Empty means EU compares
	 * every selected pair without a canonical reference.
	 */
	readonly entitiesFolder: readonly string[];
	readonly policyVersion: number;
	readonly scoringVersion: number;
}

/** The default run constants — the versions, the framework, the capabilities, the df epoch and the gates the four layer hashes are computed over (§3.1). */
export const EU_DEFAULT_CONFIG: Omit<EuConfig, keyof EuPolicy> = {
	// 6: the checker resolves each member's type text, so `abs?: string` and
	// `abs?: _Opt<string>` print the same type (§2.6, §5.0).
	normalizeVersion: 6,
	framework: "react",
	capabilities: [],
	indexSpecVersion: 1,
	dfEpoch: 1,
	// 3: every scored observation carries the compared element's name(s) in
	// `correlationKey` (§5.0), so cached blobs from the previous match form are
	// stale and must be recomputed.
	matchVersion: 3,
	filters: [],
	ignoredMembers: [],
	knownDuplicates: [],
	entitiesFolder: [],
	policyVersion: 1,
	scoringVersion: SCORING_VERSION,
};

/** The rule's option surface (meta.schema): the policy of the pair and the run constants a run may override. */
export interface EuOptions {
	readonly weights?: Partial<Record<EuCategory, number>>;
	readonly ruleWeights?: Readonly<Record<string, number>>;
	readonly threshold?: number;
	readonly confidence?: Partial<ConfidenceConf>;
	readonly normalizeVersion?: number;
	readonly framework?: string;
	readonly capabilities?: readonly string[];
	readonly indexSpecVersion?: number;
	readonly dfEpoch?: number;
	readonly matchVersion?: number;
	readonly filters?: readonly string[];
	readonly ignoredMembers?: readonly string[];
	readonly knownDuplicates?: readonly string[];
	readonly policyVersion?: number;
	readonly minPartSize?: number;
	readonly containmentThreshold?: number;
	/** Canonical reference folder(s); resolved against the lint root. */
	readonly entitiesFolder?: readonly string[];
	/** Explicit tsconfig(s) for this consumer: a path, a list of paths, or `null` (the nearest `tsconfig.json` upward is used). */
	readonly tsconfig?: string | readonly string[] | null;
	/** Output path of the atomic HTML report (default `<cacheDir>/report.html`); `false` disables the HTML report. */
	readonly reportHtmlPath?: string | false;
}

/** One match the matchers produce (§2.3): a matcher returns a match of a pair. */
export interface EuMatch {
	readonly category: string;
	readonly state: string;
	readonly x?: number;
	readonly correlationKey?: string;
}

/** The rule meta: the JSON Schema of the policy and the message definitions. */
export const EU_META: Rule.RuleMetaData = {
	type: "problem",
	docs: {
		description: "Find entities whose members duplicate the canonical ones and report a similarity verdict.",
	},
	messages: {
		duplicate: "`{{app}}` repeats `{{canon}}` — score {{score}} ({{categories}}){{detail}}",
		groupOfDuplicates: "Group of duplicates:{{connections}}",
		duplicatedPart: "`{{app}}` repeats a block of `{{canon}}` — score {{score}} ({{categories}}){{detail}}",
	},
	schema: [
		{
			type: "object",
			properties: {
				weights: {
					type: "object",
					properties: Object.fromEntries(
						EU_CATEGORIES.map((category) => [category, { type: "number" }]),
					),
					additionalProperties: false,
				},
				ruleWeights: {
					type: "object",
					additionalProperties: { type: "number" },
				},
				threshold: { type: "number" },
				confidence: {
					type: "object",
					properties: {
						alpha: { type: "number" },
						beta: { type: "number" },
						m: { type: "number" },
						penaltyExponent: { type: "number" },
						decay: { type: "number" },
					},
					additionalProperties: false,
				},
				normalizeVersion: { type: "number" },
				framework: { type: "string" },
				capabilities: { type: "array", items: { type: "string" } },
				indexSpecVersion: { type: "number" },
				dfEpoch: { type: "number" },
				matchVersion: { type: "number" },
				filters: { type: "array", items: { type: "string" } },
				ignoredMembers: { type: "array", items: { type: "string" } },
				knownDuplicates: {
					type: "array",
					items: { type: "string" },
				},
				policyVersion: { type: "number" },
				minPartSize: { type: "number" },
				containmentThreshold: { type: "number" },
				entitiesFolder: { type: "array", items: { type: "string" } },
				tsconfig: {
					anyOf: [{ type: "string" }, { type: "null" }, { type: "array", items: { type: "string" } }],
				},
				reportHtmlPath: {
					anyOf: [{ type: "string" }, { type: "boolean", enum: [false] }],
				},
			},
			additionalProperties: false,
		},
	],
};
