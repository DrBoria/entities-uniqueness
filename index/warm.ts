"use strict";

// THE WARM RUN'S PAGE. Nothing changed since the last build, so the compare is
// not re-run — but the page still has to be written (a run with `overviewPath`
// set writes it every time). Its data is rebuilt from what the index already
// holds: the facts table (every entity, with the trees the boards draw), the
// pairs table (the engine's own verdicts, stored as they were decided) and the
// groups table (the fold of those pairs).
//
// THE LINKS ARE RESOLVED ON EVERY RUN. The per-pair code lanes a build draws
// are not stored, but everything they are resolved from IS: the stored facts,
// the stored pairs and the root. So a warm run re-resolves every pair's links
// with the same `collectPairFacts` the build calls, and its page carries the
// same diff panels, lanes and ribbons a cold page does.

import type { Match } from "@md-code/entities-uniqueness/decision-maker";
import { collectPairFacts } from "@md-code/entities-uniqueness/links/index";
import type { ReportResult } from "@md-code/entities-uniqueness/report/write";

import type { Options } from "./options";
import { allFacts, getMeta, groupsOf, pairsOf } from "./store";
import type { Db, GroupRecord, PairRecord } from "./store";
import { corpusOf } from "./workflow";

/** One entity as the facts table holds it: its id and the two fields the page reads. */
type StoredEntity = Record<string, unknown> & { id?: string; name?: string; sourceFile?: string };

/** The engine's verdict as the pairs table stores it: the whole decision, as JSON. */
type Decision = Match["decision"];
type Category = Decision["signals"][string];
type Item = Category["items"][number];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === "string";

const isNumberRecord = (value: unknown): value is Readonly<Record<string, number>> =>
	isRecord(value) && Object.values(value).every(isNumber);

const isItem = (value: unknown): value is Item =>
	isRecord(value) &&
	isText(value.rule) &&
	isText(value.state) &&
	isNumber(value.x) &&
	isNumber(value.scoreWeight) &&
	isNumber(value.contribution);

const isCategory = (value: unknown): value is Category =>
	isRecord(value) &&
	isText(value.id) &&
	isNumber(value.weight) &&
	isNumber(value.score) &&
	isNumber(value.scoreWeightTotal) &&
	Array.isArray(value.items) &&
	value.items.every(isItem);

/** Everything the build serialized, checked: a truncated row is not a decision. */
const isDecision = (value: unknown): value is Decision => {
	if (!isRecord(value)) return false;
	const thresholds = value.thresholds;

	return (
		isNumber(value.similarity) &&
		Array.isArray(value.categories) &&
		value.categories.every(isCategory) &&
		isNumber(value.mass) &&
		isNumber(value.n) &&
		isNumber(value.k) &&
		isNumber(value.validity) &&
		isNumber(value.volume) &&
		isNumber(value.confidence) &&
		isNumber(value.score) &&
		isNumber(value.threshold) &&
		typeof value.match === "boolean" &&
		isRecord(value.signals) &&
		Object.values(value.signals).every(isCategory) &&
		isNumberRecord(value.weights) &&
		isNumberRecord(value.contributions) &&
		Array.isArray(value.evidencing) &&
		value.evidencing.every(isText) &&
		isRecord(thresholds) &&
		isNumber(thresholds.error) &&
		isNumber(thresholds.warn) &&
		isText(value.kind) &&
		(value.tier === null || isText(value.tier)) &&
		typeof value.isError === "boolean" &&
		Array.isArray(value.vetoes) &&
		value.vetoes.every(isText) &&
		isText(value.reason)
	);
};

/** The stored row's verdict. A row that does not parse is a corrupt index, not a
 *  clean workspace, so the run fails instead of writing a page with no numbers. */
const decisionOf = (row: PairRecord): Decision => {
	let raw: unknown;
	try {
		raw = JSON.parse(row.signals);
	} catch {
		throw new Error(`eu_pairs: the verdict of ${row.a} => ${row.b} is not JSON`);
	}
	if (!isDecision(raw)) throw new Error(`eu_pairs: the verdict of ${row.a} => ${row.b} is incomplete`);

	return raw;
};

/** One stored pair, resolved back into the engine's `Match` shape. */
const matchOf = (row: PairRecord, byId: ReadonlyMap<string, StoredEntity>): Match | null => {
	const a = byId.get(row.a);
	const b = byId.get(row.b);
	if (a === undefined || b === undefined) return null;
	const decision = decisionOf(row);

	return { a, b, decision, tier: decision.tier, kind: decision.kind, reason: row.reason || decision.reason };
};

/** One stored group, back in the shape the page's collector reads. */
const groupOf = (row: GroupRecord) => ({
	members: JSON.parse(row.members) as string[],
	canonical: row.canonical,
	pairs: JSON.parse(row.pairs) as unknown[],
	suggestion: row.suggestion,
});

/** The report a warm run renders from the index, in the shape the build hands it. */
const storedReport = (db: Db, o: Options): ReportResult => {
	const facts = allFacts(db).map((row) => ({ path: row.path, blob: row.blob }));
	const { entities } = corpusOf(facts);
	const byId = new Map<string, StoredEntity>();
	for (const entity of entities) {
		if (typeof entity.id === "string" && !byId.has(entity.id)) byId.set(entity.id, entity as StoredEntity);
	}
	const matches = pairsOf(db).flatMap((row) => {
		const match = matchOf(row, byId);

		return match === null ? [] : [match];
	});
	// The links are rebuilt from the stored facts with the SAME call the build
	// makes (`worker.ts`, the `links` phase): the warm path has no profiler, so
	// the phase is not metered here, but the answer is identical.
	const pairFacts = collectPairFacts({
		root: o.root,
		matches,
		entities,
		ignoredMembers: o.ignoredMembers,
		tuning: {},
		scoring: o.scoring,
	});

	return {
		files: Number(getMeta(db, "files") ?? facts.length),
		entityCount: entities.length,
		entities,
		matches,
		pairFacts,
		// The filters' rejects are not stored: a warm run reports what the index kept.
		dropped: [],
		pairsToCompare: [],
		weights: o.weights,
		thresholds: o.thresholds,
		ignoredMembers: o.ignoredMembers,
		verbose: false,
		groupsOfDuplicates: groupsOf(db).map(groupOf),
	};
};

export { storedReport };
