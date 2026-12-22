"use strict";

// packages/entities-uniqueness/plugin.ts — the EU product's self-description
// (§1.4, step 2: "the product describes itself"): the namespace, the rule meta,
// `compileConfig` (config + the shared L1 payload + the namespace layer hashes
// + the normalizer tap) and `runSaga`. Same shape as the other three products:
// one plugin, four namespaces, one core (@md-code/eslint-plugin).
//
// The normalizer tap and the saga are placeholders until the stages land: the
// tap returns no records and the saga returns no diagnostics; the layer hashes
// (L2..L4 through `euLayerHashes`, L1 through `euNormalizeLayerPayload`) are
// already computed here over the product's own constants (the defaults in
// config/schema.ts).

import type { SagaOutput, SagaRulePlugin, SagaStreamContext } from "@md-code/eslint-plugin/rule/types";
import { matchPairsInBatches } from "@md-code/eslint-plugin/rule/pair-matching";
import { forEachRecord } from "@md-code/eslint-plugin/rule/record-stream";
import { folderLayerOf, folderScanRoots, normalizeFolders } from "@md-code/eslint-plugin/paths";
import { postingRecordIds } from "@md-code/utils/csr";
import { pairsFromIndex } from "@md-code/utils/csr/pair-selection";
import type { SelectedPair } from "@md-code/utils/csr/pair-selection";
import { euNormalizerTap  } from "./normalize/tap.js";
import type {EuRecordForm} from "./normalize/tap.js";
import { euPostingsOfForm } from "./normalize/keys.js";
import * as usagesFilter from "./filter/usages.js";
import * as ownerPartFilter from "./filter/owner-part.js";
import * as sameSymbolFilter from "./filter/same-symbol.js";
import * as storeLinkedFilter from "./filter/store-linked.js";
import * as inheritanceFilter from "./filter/inheritance.js";
import * as knownDuplicatesFilter from "./filter/known-duplicates.js";
import { decideEu, verdictsOf } from "./decision-maker/decide.js";
import { formatEuReport } from "./report/format.js";
import { renderReportHtml } from "@md-code/entities-uniqueness/report/page";
import { registerReportPageRenderer } from "@md-code/eslint-plugin/report/html";

import {
	EU_CONFIG_KEYS,
	EU_DEFAULT_CONFIG,
	EU_DEFAULT_POLICY,
	EU_META,
	EU_NAMESPACE
	
	
} from "./config/schema.js";
import type {EuConfig, EuOptions} from "./config/schema.js";
import { euLayerHashes, euNormalizeLayerPayload } from "./config/layers.js";

const euOptionsOf = (options: readonly EuOptions[]): EuOptions => {
	const first = options[0];
	return first === undefined ? {} : first;
};

const EU_HTML_VIEW_MODULE = "@md-code/entities-uniqueness/report/page";

registerReportPageRenderer(EU_HTML_VIEW_MODULE, (_viewModule, payload) => renderReportHtml(payload));

const euConfigOf = (options: readonly EuOptions[], rootDir: string): EuConfig => {
	const raw = euOptionsOf(options);
	const threshold = raw.threshold ?? EU_DEFAULT_POLICY.threshold;
	return {
		weights: { ...EU_DEFAULT_POLICY.weights, ...raw.weights },
		ruleWeights: { ...EU_DEFAULT_POLICY.ruleWeights, ...raw.ruleWeights },
		threshold,
		confidence: { ...EU_DEFAULT_POLICY.confidence, ...raw.confidence },
		normalizeVersion: raw.normalizeVersion ?? EU_DEFAULT_CONFIG.normalizeVersion,
		framework: raw.framework ?? EU_DEFAULT_CONFIG.framework,
		capabilities: raw.capabilities ?? EU_DEFAULT_CONFIG.capabilities,
		indexSpecVersion: raw.indexSpecVersion ?? EU_DEFAULT_CONFIG.indexSpecVersion,
		dfEpoch: raw.dfEpoch ?? EU_DEFAULT_CONFIG.dfEpoch,
		matchVersion: raw.matchVersion ?? EU_DEFAULT_CONFIG.matchVersion,
		filters: raw.filters ?? EU_DEFAULT_CONFIG.filters,
		ignoredMembers: raw.ignoredMembers ?? EU_DEFAULT_CONFIG.ignoredMembers,
		knownDuplicates: raw.knownDuplicates ?? EU_DEFAULT_CONFIG.knownDuplicates,
		entitiesFolder: normalizeFolders(rootDir, raw.entitiesFolder ?? EU_DEFAULT_CONFIG.entitiesFolder),
		policyVersion: raw.policyVersion ?? EU_DEFAULT_CONFIG.policyVersion,
		minPartSize: raw.minPartSize ?? EU_DEFAULT_POLICY.minPartSize,
		containmentThreshold: raw.containmentThreshold ?? EU_DEFAULT_POLICY.containmentThreshold,
		scoringVersion: EU_DEFAULT_CONFIG.scoringVersion,
	};
};

const euPayloadOf = (config: EuConfig) => ({
	normalizeVersion: config.normalizeVersion,
	framework: config.framework,
	capabilities: config.capabilities,
	indexSpecVersion: config.indexSpecVersion,
	keySpec: EU_CONFIG_KEYS,
	dfEpoch: config.dfEpoch,
	matchVersion: config.matchVersion,
	filters: config.filters,
	ignoredMembers: config.ignoredMembers,
	knownDuplicates: config.knownDuplicates,
	entitiesFolder: config.entitiesFolder,
	policyVersion: config.policyVersion,
	weights: config.weights,
	ruleWeights: config.ruleWeights,
	threshold: config.threshold,
	confidence: config.confidence,
	minPartSize: config.minPartSize,
	containmentThreshold: config.containmentThreshold,
});

export const euPlugin: SagaRulePlugin<EuOptions, EuConfig> = {
	namespace: EU_NAMESPACE,
	meta: EU_META,
	htmlViewModule: EU_HTML_VIEW_MODULE,
	compileConfig: (options, _settings, rootDir) => {
		const config = euConfigOf(options, rootDir);
		return {
			config,
			tsconfig: euOptionsOf(options).tsconfig ?? null,
			layers: euLayerHashes(euPayloadOf(config)),
			normalizeLayer: euNormalizeLayerPayload(euPayloadOf(config)),
			normalizerTap: {
				namespace: EU_NAMESPACE,
				needsTypeChecker: true,
				extract: (file, checker, config, resolutions) => euNormalizerTap.extract(file, checker, config, resolutions),
			},
			reindexFromStream1: (_recordId: number, form: unknown, runConfig: EuConfig) =>
				euPostingsOfForm(form, runConfig),
			// Canonical folder options that escape the lint root join the scan scope
			// as absolute scan roots; inside-root folders add nothing.
			scanRoots: folderScanRoots(rootDir, config.entitiesFolder ?? []),
		};
	},
	runSaga: (stream: SagaStreamContext<EuConfig>): SagaOutput => {
		const pairs = runEuFilterStage(stream);
		stream.addDerivedKeys([]);
		const { matchesDelta, freshMatches } = matchPairsInBatches(
			stream,
			pairs,
			"@md-code/entities-uniqueness/matcher/run",
			"runEuMatcher",
		);
		// The decision-maker reads the fresh payloads of this run and, for a cached
		// match, the cache row of that pair (§1.4 step 6).
		const decideCount = { value: 0 };
		const { verdicts, findings } = decideEu(stream, pairs, decideCount, freshMatches);
		const { diagnostics, htmlPayload } = formatEuReport(stream, findings, freshMatches);
		return { matchesDelta, verdictsDelta: verdictsOf(verdicts), diagnostics, htmlPayload };
	},
};

/**
 * The canonical-folder orientation of one selected pair (§2.4): the oriented
 * pair carries `a` = app (the side that may duplicate) and `b` = canon (the
 * canonical reference the duplicate is measured against).
 *
 * With no canonical folder declared (`entitiesFolder` empty) the pair stays
 * unchanged — EU compares every selected pair. With folders declared:
 * - a record outside every folder (layer -1) is the app, the record inside is
 *   the canon;
 * - two records on different canonical layers: the higher layer index (the
 *   inner folder) is the app, the lower one the canon.
 *
 * `null` drops the pair: one record has no metadata, or both records sit
 * outside every folder / on the very same canonical layer — a record is never
 * a duplicate of another record on its own layer.
 */
const orientedPairOf = (
	stream: SagaStreamContext<EuConfig>,
	pair: SelectedPair,
): SelectedPair | null => {
	const folder = stream.config.entitiesFolder;
	if (folder.length === 0) return pair;
	const metaA = stream.recordMeta(pair.a);
	const metaB = stream.recordMeta(pair.b);
	if (metaA === null || metaB === null) return null;
	const layerA = folderLayerOf(metaA.fileKey, folder);
	const layerB = folderLayerOf(metaB.fileKey, folder);
	if (layerA === layerB) return null;
	if (layerA === -1) return { a: pair.a, b: pair.b };
	if (layerB === -1) return { a: pair.b, b: pair.a };
	return layerA > layerB ? { a: pair.a, b: pair.b } : { a: pair.b, b: pair.a };
};

/**
 * The filter stage of the EU product: selected pairs over the posting index,
 * then the two EU filters, in the order they are declared.
 *
 * - `pairsFromIndex` builds the pairs over the shared `PostingCsrView` (§2.4:
 *   a pair is selected by containment — the share of shared non-stop keys
 *   reaches `containmentThreshold`; the records of a key's posting block
 *   combine inside the block and stop keys are skipped). The selection takes
 *   the records of the changed files (`changedRecordIds`); on a cold run
 *   (empty set) it selects over every record the index holds.
 * - `usages` drops the pair when one entity imports or calls the other (§5: a
 *   composition is a dependency, not a duplicate).
 * - `same-symbol` drops the pair when two records name one declaration.
 * - `store-linked` drops the pair when one record is a framework store's
 *   generated type.
 * - `inheritance` drops the pair when one record declares the other as its base
 *   (§5 example 3: `PaymentGatewayError implements ApiErrorShape` → a `declare`
 *   edge → the pair is no longer two independent entities, one is an extension).
 * - `knownDuplicates` drops a pair the config declares a known duplicate (two
 *   files on two DIFFERENT globs).
 *
 * The surviving pairs are the input of the matcher stage; they are returned so the
 * caller can wire the next slice without re-running the selection.
 */
const runEuFilterStage = (
	stream: SagaStreamContext<EuConfig>,
): SelectedPair[] => {
	// The form-carrying filters read only two small facts of each record: read
	// every record once, keep the facts keyed by record id, release the form.
	const sameSymbolFacts = new Map<number, sameSymbolFilter.SameSymbolFacts | null>();
	const storeLinkedFacts = new Map<number, storeLinkedFilter.StoreLinkedFacts | null>();
	forEachRecord<EuConfig, EuRecordForm>(stream, postingRecordIds(stream.postings), (recordId, form) => {
		sameSymbolFacts.set(recordId, sameSymbolFilter.factsOf(form));
		storeLinkedFacts.set(recordId, storeLinkedFilter.factsOf(form));
	});

	const pairs = pairsFromIndex(stream.postings, {
		recordIdsRestriction: stream.changedRecordIds,
		containmentThreshold: stream.config.containmentThreshold,
	});
	const surviving: SelectedPair[] = [];
	for (const pair of pairs) {
		// canonical-folder orientation (§2.4): app (a) and canon (b) fixed before
		// the filters; a pair with no canonical position is dropped here.
		const oriented = orientedPairOf(stream, pair);
		if (oriented === null) continue;
		// owner-part: one record nested inside the other → part and whole, not a duplicate (§6 item 11).
		if (!ownerPartFilter.test(stream.recordMeta, oriented.a, oriented.b).proceed) continue;
		// usages: one entity imports/uses the other → not duplicates, refused.
		if (!usagesFilter.test(stream.recordMeta, oriented.a, oriented.b, stream.edges).proceed) {
			continue;
		}
		// same-symbol: the edges point both records at ONE declaration (a shared
		// declaration pointer, or one record's edge naming the other's file+name) →
		// not duplicates, refused. Equal names alone never refuse.
		if (
			!sameSymbolFilter
				.testFacts(
					stream.recordMeta,
					oriented.a,
					oriented.b,
					stream.edges,
					sameSymbolFacts.get(oriented.a) ?? null,
					sameSymbolFacts.get(oriented.b) ?? null,
				)
				.proceed
		) {
			continue;
		}
		// store-linked: a framework store generates an instance type (`Instance<typeof Model>`) — the
		// generated type is the store's own output, not a hand-written duplicate.
		if (
			!storeLinkedFilter.testFacts(
				storeLinkedFacts.get(oriented.a) ?? null,
				storeLinkedFacts.get(oriented.b) ?? null,
			).proceed
		) {
			continue;
		}
		// inheritance: one record declares the other → not duplicates, refused.
		if (!inheritanceFilter.test(stream.recordMeta, oriented.a, oriented.b, stream.edges).proceed) {
			continue;
		}
		// known-duplicates: a config-declared pair (two different globs) is already
		// decided → refused.
		if (
			!knownDuplicatesFilter
				.test(stream.recordMeta, oriented.a, oriented.b, stream.config.knownDuplicates)
				.proceed
		) {
			continue;
		}
		surviving.push(oriented);
	}
	return surviving;
};

export type { EuConfig, EuOptions };
