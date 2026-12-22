"use strict";

// packages/entities-uniqueness/config/layers.ts — the per-namespace layer hashes
// (§3.1; §3.3: the mechanism NamespaceLayerHashes + planNamespaceInvalidation is
// fully uniform for all four products — only the payload differs per product).
//
// L1 (normalization) is SHARED: one codec, one hash per run, no namespace — the
// product only declares the payload (`euNormalizeLayerPayload`), the shared
// `hashNormalizeLayer` of `@md-code/utils` hashes it once, and it lives in
// `run_meta`. The product owns L2, L3 and L4.
//
// `hashConfigLayer` takes one canonical payload per layer; the payload is what
// determines whether that layer had to be recomputed (§3.1):
//   l2Index     — the key specification of PostingCSR/EdgeCSR plus df_epoch;
//   l3Match     — the filters, the matchers and their versions, ignoredMembers;
//   l4Policy    — the weights, the threshold, the evidence confidence and
//     SCORING_VERSION (the scoring engine version, part of L4 of CU/EU/UU).
//
// Domain-blind payload: the layer hashes are hashed through the shared function
// of `@md-code/utils` only; the numbers and constants live in schema.ts.

import { SCORING_VERSION } from "@md-code/utils/evidence/scoring";
import type { NamespaceLayerHashes, SharedLayerPayload } from "@md-code/eslint-plugin/rule/types";
import { hashConfigLayer } from "@md-code/utils/hash/layer-hash";

import type { EuPolicy } from "./schema.js";
import { EU_NAMESPACE } from "./schema.js";

/**
 * The payload each layer is hashed over (§3.1): the policy of the pair (the
 * weights, the rule weights, the threshold, the confidence) plus the run
 * constants the layer owners declare — the versions, the framework, the
 * capabilities, the key specification, the df epoch, the filters and the
 * ignored members.
 */
export interface EuLayerPayload extends EuPolicy {
	readonly normalizeVersion: number;
	readonly framework: string;
	readonly capabilities: readonly string[];
	readonly indexSpecVersion: number;
	readonly keySpec: readonly string[];
	readonly dfEpoch: number;
	readonly matchVersion: number;
	readonly filters: readonly string[];
	readonly ignoredMembers: readonly string[];
	/** The config's known-duplicates globs — part of the L3 payload (§5). */
	readonly knownDuplicates: readonly string[];
	/** The config's canonical reference folders — part of the L3 payload (§2.4 orientation). */
	readonly entitiesFolder: readonly string[];
	readonly policyVersion: number;
}

/**
 * The shared L1 payload of the `eu` product (§3.1): the normalizer version, the
 * framework selection and the capabilities (which readers are enabled). It is
 * hashed by the shared `hashNormalizeLayer` of `@md-code/utils` once per run,
 * without a namespace.
 */
export const euNormalizeLayerPayload = (payload: EuLayerPayload): SharedLayerPayload => ({
	normalizeVersion: payload.normalizeVersion,
	framework: payload.framework,
	capabilities: payload.capabilities,
});

/**
 * Compute the three hashes of the L2..L4 layers for the `eu` namespace (§3.1).
 * L1 is shared and has no namespace — see `euNormalizeLayerPayload` above.
 * `payload` — the values each layer is hashed over: the product's own, without
 * defaults — the rule takes it from the rule options or from the config.
 */
export const euLayerHashes = (payload: EuLayerPayload): NamespaceLayerHashes => ({
	l2Index: hashConfigLayer(EU_NAMESPACE, "l2-index", {
		indexSpecVersion: payload.indexSpecVersion,
		keySpec: payload.keySpec,
		dfEpoch: payload.dfEpoch,
	}),
	l3Match: hashConfigLayer(EU_NAMESPACE, "l3-match", {
		matchVersion: payload.matchVersion,
		filters: payload.filters,
		ignoredMembers: payload.ignoredMembers,
		knownDuplicates: payload.knownDuplicates,
		containmentThreshold: payload.containmentThreshold,
		entitiesFolder: payload.entitiesFolder,
	}),
	l4Policy: hashConfigLayer(EU_NAMESPACE, "l4-policy", {
		policyVersion: payload.policyVersion,
		weights: payload.weights,
		ruleWeights: payload.ruleWeights,
		threshold: payload.threshold,
		confidence: payload.confidence,
		minPartSize: payload.minPartSize,
		scoringVersion: SCORING_VERSION,
	}),
});
