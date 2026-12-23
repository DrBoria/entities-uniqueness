"use strict";

// packages/entities-uniqueness/decision-maker/decide.ts — the EU decision-maker
// (§1.2 level 3: "decision-maker/decide.ts, report/{format.ts,page.tsx}"; §2.5:
// "cu, uu, eu and fa keep exactly the same set of directories", no barrel). The
// matcher's observations of a pair are put to the shared evidence engine
// (`@md-code/utils/evidence/scoring`); the pairs whose score reached the
// threshold are grouped with Union-Find over their record ids (§6 item 10):
//   - a class of two records is the ordinary `duplicate`;
//   - a class of three or more records is ONE `groupOfDuplicates` finding at the
//     smallest record id, listing the other members; the pairs inside the group
//     are not findings of their own;
//   - a matched pair where one record is a nested piece (§6 item 11) is a part
//     and whole, not a duplicate: when the inner record's normal form equals a
//     same-size piece of the outer record's form and its size reaches
//     `minPartSize`, the finding is `duplicatedPart` on the inner record's line.
//
// The config handed to the engine is assembled PER PAIR over the rules the
// matchers actually emitted (no rule-name list lives in the config type or here,
// §1.3): every rule is declared in its category with the policy's weight
// (`config.ruleWeights[rule] ?? 1`, default 1) used as both scoreWeight and
// evidenceWeight (§5.0).
//
// Two reuses, both read straight from the stream (§3.3 scenario 4, L4_POLICY_ONLY):
//   - a pair whose match is already cached under the current L3 policy needs no
//     worker call: its observations are read back from the match blob and the
//     engine scores them here;
//   - a pair whose verdict is already cached under the current L4 policy is NOT
//     recomputed: its verdict row is carried over as-is (the matchers never run).
//
// The `tier` mapping is the same as the other two products' and the document
// defines it: a Duplicate row of `verdicts_cache` (L4, the top block) carries
// `tier = 1` (TIER_DUPLICATE), a non-Duplicate carries 0 (TIER_NONE).

import { classesOf } from "@md-code/utils/algos";
import type { EquivalenceClass } from "@md-code/utils/algos";
import { decodeBlobZstd, encodeBlobZstd } from "@md-code/utils/csr";
import { decodeMatchBlob } from "@md-code/utils/match/blob";
import { decide as decideEvidence, leadingCategory } from "@md-code/utils/evidence/scoring";
import type { Decision, Observation, ScoringConfig } from "@md-code/utils/evidence/scoring";
import type { SelectedPair } from "@md-code/utils/csr/pair-selection";

import type { RecordMeta, SagaOutput, SagaStreamContext } from "@md-code/eslint-plugin/rule/types";

import type { EuConfig } from "../config/schema.js";
import { EU_CATEGORIES } from "../config/schema.js";
import type { EuRecordForm } from "../normalize/tap.js";

/** The recompute counter, mutable so the caller sees the count after the call. */
export interface DecideCount {
	value: number;
}

/** The tier a matched pair carries — a Duplicate row of `verdicts_cache` (L4). */
export const TIER_DUPLICATE = 1;

/** The tier a pair that is not a duplicate carries — no severity. */
export const TIER_NONE = 0;

/** The severity every finding carries: a finding is the run's verdict, never a
 * softer reading of it — one threshold decides, and it decides it is an error. */
export type DecisionSeverity = "error";

/** The kinds of finding the decision-maker emits (§6 items 10–11). */
export type DecisionKind = "duplicate" | "groupOfDuplicates" | "duplicatedPart";

/** One verdict as the delta carries it: the two ids, the engine's numbers, the group. */
export interface EuVerdict {
	readonly recordA: number;
	readonly recordB: number;
	readonly score: number;
	readonly tier: number;
	readonly severity: DecisionSeverity;
	groupId: number | null;
	readonly metaBlob: Uint8Array;
}

/** One finding the report turns into a diagnostic and a page row. */
export interface EuFinding {
	readonly kind: DecisionKind;
	/** The record whose file and line carry the message (the anchor). */
	readonly recordA: number;
	/** The other record of a pair; null for a group finding. */
	readonly recordB: number | null;
	readonly score: number;
	readonly tier: number;
	readonly severity: DecisionSeverity;
	/** The category with the top contribution to the verdict. */
	readonly category: string;
	readonly groupId: number | null;
	/** For a group: the other member record ids, ascending. */
	readonly members: readonly number[];
    readonly verdict: { readonly duplicate: boolean; readonly score: number };
    readonly categories: Readonly<Record<string, number>>;
    readonly metaBlob: Uint8Array;
}

/** The meta blob the verdict carries: the verdict, the engine's per-category scores. */
interface VerdictMeta {
	readonly verdict: { readonly duplicate: boolean; readonly score: number };
	readonly categories: Readonly<Record<string, number>>;
}

/**
 * The ScoringConfig for ONE pair: the product's category weights and threshold,
 * and the rules of each category are those the matchers ACTUALLY emitted, each
 * with the weight the policy names for it (`config.ruleWeights[rule] ?? 1`, used
 * as both scoreWeight and evidenceWeight, §5.0). No list of rule names lives
 * here or in the config type: the rules arrive from the observations (§1.3).
 */
const euScoringConfigFor = (
	config: EuConfig,
	observations: readonly Observation[],
): ScoringConfig => {
	const categories: Record<string, { weight: number; rules: Record<string, { scoreWeight: number; evidenceWeight: number }> }> = {};
	const categoryWeight = (id: string): number => (config.weights as Record<string, number>)[id] ?? 0;
	// Every category the policy names is declared (the engine iterates over config
	// categories; an empty one contributes weight × 0 — the engine's own arithmetic).
	for (const id of EU_CATEGORIES) {
		categories[id] = { weight: categoryWeight(id), rules: {} };
	}
	for (const observation of observations) {
		const category = (categories[observation.category] ??= { weight: categoryWeight(observation.category), rules: {} });
		if (category.rules[observation.rule] !== undefined) continue;
		const weight = config.ruleWeights[observation.rule] ?? 1;
		category.rules[observation.rule] = { scoreWeight: weight, evidenceWeight: weight };
	}

	return { categories, confidence: config.confidence, threshold: config.threshold };
};

/** The categories of one verdict, as the meta blob and the report read them. */
const categoryScoresOf = (decision: Decision): Record<string, number> =>
	Object.fromEntries(decision.categories.map((category) => [category.id, category.score]));

/** Read the category scores a verdict meta blob carries; `{}` when it states none. */
const verdictCategoryScoresOf = (metaBlob: Uint8Array): Record<string, number> => {
	let meta: unknown;
	try {
		meta = decodeBlobZstd(metaBlob);
	} catch {
		return {};
	}
	if (typeof meta !== "object" || meta === null || Array.isArray(meta)) return {};
	const categories = (meta as Record<string, unknown>)["categories"];
	if (typeof categories !== "object" || categories === null || Array.isArray(categories)) return {};
	const scores: Record<string, number> = {};
	for (const [id, value] of Object.entries(categories)) {
		if (typeof value === "number" && Number.isFinite(value)) scores[id] = value;
	}

	return scores;
};

/** The category with the top contribution in one verdict's meta blob. */
const topCategoryOf = (verdict: { readonly metaBlob: Uint8Array }, config: EuConfig): string =>
	leadingCategory(verdictCategoryScoresOf(verdict.metaBlob), config.weights as Readonly<Record<string, number>>);

/**
 * Judge one pair: the engine over the pair's observations, `null` when it cannot.
 * The observations come from the run's OWN matches (the matcher stage's matches
 * are still in `matchesDelta` — the session writes them to `match_cache` only
 * after `runSaga` returns), and from `match_cache` when this run produced no
 * match for the pair (§3.3 scenario 1: L4_POLICY_ONLY re-decides over the
 * cached match with 0 matcher calls).
 */
const judge = (
	stream: SagaStreamContext<EuConfig>,
	pair: SelectedPair,
	config: EuConfig,
	freshMatch: Uint8Array | null,
): Decision | null => {
	// The cached match is only usable under BOTH records' current form hashes
	// (§3.2 rule 2): a row kept from an older form of either record is a stale
	// match — the pair gets no verdict from it, the matchers run.
	const metaA = stream.recordMeta(pair.a);
	const metaB = stream.recordMeta(pair.b);
	const match =
		freshMatch ?? (metaA !== null && metaB !== null ? stream.readCachedMatches(pair.a, pair.b, metaA.formHash, metaB.formHash) : null);
	if (match === null) return null; // the matchers must run first — no verdict for this pair yet
	const observations: readonly Observation[] | null = decodeMatchBlob(match);
	// A blob whose match/mismatch carries no place is a pre-place blob (§3.2
	// rule 3): it cannot be read — same path as no match at all.
	if (observations === null) return null;
	return decideEvidence(euScoringConfigFor(config, observations), observations);
};

/** The stored form size: the members the EU projection counts. */
const partSizeOf = (form: EuRecordForm | null): number => (form === null ? 0 : (form.members?.length ?? 0));

/** The shape of one stored form, without the declaration's own identity and lines. */
const formShapeOf = (form: EuRecordForm): string =>
	JSON.stringify({
		entityKind: form.entityKind,
		members: form.members
			.map((member) => ({
				kind: member.kind,
				name: member.name,
				optional: member.optional,
				readonly: member.readonly,
				type: member.type,
				value: member.value ?? null,
			}))
			.sort((left, right) => `${left.kind}:${left.name}`.localeCompare(`${right.kind}:${right.name}`)),
		extends: [...form.extends].sort(),
		implements: [...form.implements].sort(),
	});

/** Is `ancestor` reachable from `record` through the parent_record_id chain? */
const isAncestorOf = (stream: SagaStreamContext<EuConfig>, ancestor: number, record: number): boolean => {
	const seen = new Set<number>();
	let current: number | null = stream.recordMeta(record)?.parentRecordId ?? null;
	while (current !== null && !seen.has(current)) {
		if (current === ancestor) return true;
		seen.add(current);
		current = stream.recordMeta(current)?.parentRecordId ?? null;
	}

	return false;
};

/** Every record nested inside `record` through `childRecords`, depth first. */
const piecesOf = (
	stream: SagaStreamContext<EuConfig>,
	record: number,
): readonly { readonly recordId: number; readonly meta: RecordMeta }[] => {
	const out: { readonly recordId: number; readonly meta: RecordMeta }[] = [];
	const seen = new Set<number>([record]);
	const visit = (parent: number): void => {
		for (const child of stream.childRecords?.(parent) ?? []) {
			if (seen.has(child.recordId)) continue;
			seen.add(child.recordId);
			out.push(child);
			visit(child.recordId);
		}
	};
	visit(record);

	return out;
};

/**
 * The inner record and the record it was compared with, or `null` when the
 * judged pair is not part and whole (§6 item 11): one record nested inside the
 * other, or one nested record against a record that is not nested. Two
 * top-level records and two nested records are an ordinary pair.
 */
const partOf = (
	stream: SagaStreamContext<EuConfig>,
	recordA: number,
	recordB: number,
): { inner: number; other: number } | null => {
	const metaA = stream.recordMeta(recordA);
	const metaB = stream.recordMeta(recordB);
	if (metaA === null || metaB === null) return null;
	if (isAncestorOf(stream, recordA, recordB)) return { inner: recordB, other: recordA };
	if (isAncestorOf(stream, recordB, recordA)) return { inner: recordA, other: recordB };
	const nestedA = metaA.parentRecordId !== null;
	const nestedB = metaB.parentRecordId !== null;
	if (nestedA === nestedB) return null;
	return nestedA ? { inner: recordA, other: recordB } : { inner: recordB, other: recordA };
};

/**
 * The document's §6 item 11 test over the stored forms: the inner record's
 * normal form equals the form of a same-size piece of the record it was
 * compared with. The piece is the other record itself (same size and same
 * form), a record nested inside it, or the inner itself when the other record
 * is its outer.
 */
const isPartFinding = (stream: SagaStreamContext<EuConfig>, inner: number, other: number): boolean => {
	const innerMeta = stream.recordMeta(inner);
	const otherMeta = stream.recordMeta(other);
	if (innerMeta === null || otherMeta === null) return false;
	const innerForm = stream.readBlob<EuRecordForm>(inner);
	if (innerForm === null) return false;
	const innerSize = partSizeOf(innerForm);
	if (innerSize < stream.config.minPartSize) return false;
	if (isAncestorOf(stream, other, inner)) return true;
	const innerShape = formShapeOf(innerForm);
	const otherForm = stream.readBlob<EuRecordForm>(other);
	if (otherForm !== null && partSizeOf(otherForm) === innerSize && formShapeOf(otherForm) === innerShape) return true;
	for (const piece of piecesOf(stream, other)) {
		const pieceForm = stream.readBlob<EuRecordForm>(piece.recordId);
		if (pieceForm === null) continue;
		if (partSizeOf(pieceForm) !== innerSize) continue;
		if (formShapeOf(pieceForm) === innerShape) return true;
	}

	return false;
};

/** Turn the matched verdicts into findings by the §6 items 10–11 rules. */
const findingsOf = (stream: SagaStreamContext<EuConfig>, verdicts: readonly EuVerdict[]): readonly EuFinding[] => {
	const findings: EuFinding[] = [];
	const duplicateVerdicts: EuVerdict[] = [];
	const categories = new Map<EuVerdict, string>();
	const scoresOf = (verdict: EuVerdict): Readonly<Record<string, number>> => verdictCategoryScoresOf(verdict.metaBlob);
	const categoryOf = (verdict: EuVerdict): string => {
		const known = categories.get(verdict);
		if (known !== undefined) return known;
		const computed = topCategoryOf(verdict, stream.config);
		categories.set(verdict, computed);

		return computed;
	};
	for (const verdict of verdicts) {
		if (verdict.tier === TIER_NONE) continue;
		const part = partOf(stream, verdict.recordA, verdict.recordB);
		if (part !== null && isPartFinding(stream, part.inner, part.other)) {
			findings.push({
				kind: "duplicatedPart",
				recordA: part.inner,
				recordB: part.other,
				score: verdict.score,
				tier: verdict.tier,
				severity: verdict.severity,
				category: categoryOf(verdict),
				groupId: null,
				members: [],
				verdict: { duplicate: verdict.tier !== TIER_NONE, score: verdict.score },
				categories: scoresOf(verdict),
				metaBlob: verdict.metaBlob,
			});
			continue;
		}
		duplicateVerdicts.push(verdict);
	}

	const classes: readonly EquivalenceClass[] = classesOf(
		duplicateVerdicts.map((verdict) => ({ a: verdict.recordA, b: verdict.recordB })),
	);
	const classByRecord = new Map<number, EquivalenceClass>();
	for (const cls of classes) for (const member of cls.members) classByRecord.set(member, cls);

	for (const verdict of verdicts) {
		if (verdict.tier === TIER_NONE) continue;
		const cls = classByRecord.get(verdict.recordA) ?? classByRecord.get(verdict.recordB);
		verdict.groupId = cls === undefined ? null : cls.anchor;
	}

	// `classByRecord` maps every class's members to that class, so one pass over
	// the duplicate verdicts groups them by class — no per-class rescan of the
	// verdict list. Membership of a duplicate verdict implies membership of
	// `recordA` itself, so grouping by `recordA` is exact.
	const groupVerdictsByClass = new Map<EquivalenceClass, EuVerdict[]>();
	for (const verdict of duplicateVerdicts) {
		const cls = classByRecord.get(verdict.recordA);
		if (cls === undefined) continue;
		const list = groupVerdictsByClass.get(cls);
		if (list === undefined) groupVerdictsByClass.set(cls, [verdict]);
		else list.push(verdict);
	}

	for (const cls of classes) {
		// Verdicts of the class in the verdict order they were collected in;
		// every member of the class reaches it through `recordA`.
		const groupVerdicts = groupVerdictsByClass.get(cls) ?? [];
		if (cls.members.length >= 3) {
			const first = groupVerdicts[0];
			findings.push({
				kind: "groupOfDuplicates",
				recordA: cls.anchor,
				recordB: null,
				score: groupVerdicts[0]?.score ?? 0,
				tier: TIER_DUPLICATE,
				severity: groupVerdicts[0]?.severity ?? "error",
				category: first === undefined ? "" : categoryOf(first),
				groupId: cls.anchor,
				members: cls.members.slice(1),
				verdict: { duplicate: true, score: groupVerdicts[0]?.score ?? 0 },
				categories: first === undefined ? {} : scoresOf(first),
				metaBlob: first === undefined ? new Uint8Array(0) : first.metaBlob,
			});
			continue;
		}
		for (const verdict of groupVerdicts) {
			findings.push({
				kind: "duplicate",
				recordA: verdict.recordA,
				recordB: verdict.recordB,
				score: verdict.score,
				tier: verdict.tier,
				severity: verdict.severity,
				category: categoryOf(verdict),
				groupId: cls.anchor,
				members: [],
				verdict: { duplicate: verdict.tier !== TIER_NONE, score: verdict.score },
				categories: scoresOf(verdict),
				metaBlob: verdict.metaBlob,
			});
		}
	}

	const inClass = new Set<number>();
	for (const cls of classes) for (const member of cls.members) inClass.add(member);
	for (const verdict of duplicateVerdicts) {
		if (inClass.has(verdict.recordA)) continue;
		findings.push({
			kind: "duplicate",
			recordA: verdict.recordA,
			recordB: verdict.recordB,
			score: verdict.score,
			tier: verdict.tier,
			severity: verdict.severity,
			category: categoryOf(verdict),
			groupId: null,
			members: [],
			verdict: { duplicate: verdict.tier !== TIER_NONE, score: verdict.score },
			categories: scoresOf(verdict),
			metaBlob: verdict.metaBlob,
		});
	}

	findings.sort((left, right) => left.recordA - right.recordA || left.kind.localeCompare(right.kind));

	return findings;
};

/**
 * The verdicts of the surviving pairs: every pair either reuses its cached verdict
 * row under the current L4 policy or is judged by the engine, then the matching
 * pairs are grouped with Union-Find and every member of a class carries the class's
 * smallest record id as its `groupId`. `decideCount.value` counts the engine calls
 * of this run (the smoke reads it to prove the L4 cache is reused).
 */
const decideEu = (
	stream: SagaStreamContext<EuConfig>,
	pairs: readonly SelectedPair[],
	decideCount: DecideCount,
	freshMatches: ReadonlyMap<string, Uint8Array>,
): { readonly verdicts: readonly EuVerdict[]; readonly findings: readonly EuFinding[] } => {
	const config = stream.config;
	const verdicts: EuVerdict[] = [];
	for (const pair of pairs) {
		const cached = stream.readCachedVerdicts(pair.a, pair.b);
		if (cached !== null) {
			verdicts.push({
				recordA: pair.a,
				recordB: pair.b,
				score: cached.score,
				tier: cached.tier,
				severity: "error",
				groupId: cached.groupId,
				metaBlob: cached.metaBlob,
			});
			continue;
		}

		const decision = judge(stream, pair, config, freshMatches.get(`${pair.a}:${pair.b}`) ?? null);
		if (decision === null) continue;
		decideCount.value += 1;
		const matched = decision.match;
		const meta: VerdictMeta = {
			verdict: { duplicate: matched, score: decision.score },
			categories: categoryScoresOf(decision),
		};
		verdicts.push({
			recordA: pair.a,
			recordB: pair.b,
			score: decision.score,
			tier: matched ? TIER_DUPLICATE : TIER_NONE,
			severity: "error",
			groupId: null,
			metaBlob: encodeBlobZstd(meta),
		});
	}

	return { verdicts, findings: findingsOf(stream, verdicts) };
};

/** The delta payload of the verdicts: the shape `SagaOutput.verdictsDelta` carries. */
const verdictsOf = (verdicts: readonly EuVerdict[]): NonNullable<SagaOutput["verdictsDelta"]> =>
	verdicts.map((verdict) => ({
		recordA: verdict.recordA,
		recordB: verdict.recordB,
		score: verdict.score,
		tier: verdict.tier,
		groupId: verdict.groupId,
		metaBlob: verdict.metaBlob,
	}));

export { decideEu, euScoringConfigFor, verdictsOf };
export type { VerdictMeta };
