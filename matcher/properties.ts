"use strict";

// ── PROPERTIES: the data shape, and the member view every rule reads ───────
//
// The two property sets are paired BY NAME: a name only one side declares is a
// mismatch, a shared name whose canonical types differ is a mismatch, and a
// placeholder type (`object` / `array`) is a partial. `ignoredMembers` is applied
// HERE, once, to every list a rule reads; the view, the set arithmetic and the
// name pairing live here too, so methods, signatures and the report read one list.
//
// `shapeScore` is the report's view of the same observations: the category score
// the engine computed, so a painted number can never disagree with the verdict.

import { scoreCategory } from "@md-code/utils/evidence/scoring";
import type { Observation, ScoringConfig } from "@md-code/utils/evidence/scoring";
import { fuzzyMatchSets } from "@md-code/utils/text/fuzzy";

import { NEAR_MISS_FLOOR, RUBRIC } from "@md-code/entities-uniqueness/config/defaults";
import { CATEGORY, EVIDENCE_STATE, MEMBER_NOISE, RULE } from "@md-code/entities-uniqueness/constants";
import { observed } from "@md-code/entities-uniqueness/matcher/types";
import { typeObservation, typesAgree } from "@md-code/entities-uniqueness/matcher/type-observation";
import type { EntityLike, MethodLike, PropertyLike, TypeIdentity } from "@md-code/entities-uniqueness/matcher/types";
import { sameTypeIdentity } from "@md-code/entities-uniqueness/matcher/usage";
import { GENERIC_TYPES } from "@md-code/entities-uniqueness/normalizer/extract";

/** What one entity's members look like once the ignore list is applied. */
type MemberView = {
	ignored: ReadonlySet<string>;
	properties: ReadonlySet<string>;
	methods: ReadonlySet<string>;
	types: ReadonlyMap<string, string>;
	identities: ReadonlyMap<string, TypeIdentity | null>;
	brands: ReadonlySet<string>;
	total: number;
};

/** One paired name of two member sets, and how alike the spelling is. */
type MemberPair = { left: string; right: string; similarity: number; exact: boolean };

/** The report's per-category view: the score the engine computed, plus counters. */
type SignalResult = { score: number; /** How many valid observations the engine compared for this category. */ n: number; hasEvidence: boolean; evidence: Record<string, unknown> };

const round = (value: number): number => Math.round(value * 1000) / 1000;

const ignoredSets = new WeakMap<readonly string[], ReadonlySet<string>>();

/** The ignore list as a set, memoised per array instance. */
const ignoredOf = (list: unknown): ReadonlySet<string> => {
	if (!Array.isArray(list)) return new Set<string>();
	let set = ignoredSets.get(list);
	if (!set) {
		set = new Set<string>(list.map(String));
		ignoredSets.set(list, set);
	}

	return set;
};

const views = new WeakMap<object, MemberView>();

/** The members of one entity, with the ignored ones removed everywhere. */
const viewOf = (entity: EntityLike, ignored: ReadonlySet<string>): MemberView => {
	const previous = views.get(entity);
	if (previous && previous.ignored === ignored) return previous;
	const named = (entity.properties ?? []).filter(
		(property): property is PropertyLike & { name: string } => Boolean(property && property.name && !ignored.has(property.name)),
	);
	const methods = (entity.methods ?? []).filter(
		(method): method is MethodLike & { name: string } =>
			Boolean(method && method.name && !ignored.has(method.name) && !MEMBER_NOISE.includes(method.name)),
	);
	const view: MemberView = {
		ignored,
		properties: new Set(named.map((property) => property.name)),
		methods: new Set(methods.map((method) => method.name)),
		types: new Map(named.map((property) => [property.name, String(property.type ?? "")])),
		identities: new Map(named.map((property) => [property.name, property.typeIdentity ?? null])),
		brands: new Set(named.filter((property) => property.type === "true" || property.type === "false").map((property) => property.name)),
		total: named.length,
	};
	views.set(entity, view);

	return view;
};

/** The member view of one entity — the one place `ignoredMembers` is read. */
const memberNames = (entity: EntityLike, ignoredMembers?: readonly string[]): MemberView =>
	viewOf(entity, ignoredOf(ignoredMembers));

/** Jaccard and overlap of two name sets in one pass. */
const overlaps = (A: ReadonlySet<string>, B: ReadonlySet<string>) => {
	let inter = 0;
	for (const name of A) if (B.has(name)) inter += 1;
	const ratio = (top: number) => (A.size === 0 && B.size === 0 ? 1 : top === 0 ? 0 : inter / top);

	return { jaccard: ratio(A.size + B.size - inter), overlap: ratio(Math.min(A.size, B.size)), inter, union: A.size + B.size - inter };
};

/** Shared names split by type agreement; `generic` counts placeholder types. */
const typeAgreement = (left: MemberView, right: MemberView) => {
	const same: string[] = [];
	const differ: string[] = [];
	let generic = 0;
	for (const [name, type] of left.types) {
		if (!right.types.has(name)) continue;
		const other = String(right.types.get(name));
		if (typesAgree(type, other)) same.push(name);
		else differ.push(name);
		if (GENERIC_TYPES.has(type) || GENERIC_TYPES.has(other)) generic += 1;
	}

	return { same, differ, shared: same.length + differ.length, generic };
};

/** The pairing methods and signatures share: exact names first, then near misses. */
const pairMembers = (A: ReadonlySet<string>, B: ReadonlySet<string>, floor: number = NEAR_MISS_FLOOR): MemberPair[] => {
	const shared = [...A].filter((name) => B.has(name)).map((name) => ({ left: name, right: name, similarity: 1, exact: true }));
	if (shared.length > 0) return shared;

	return fuzzyMatchSets([...A], [...B], { floor });
};

/** The names of the larger side, `left` first when the sides are equal. */
const universeOf = (left: ReadonlySet<string>, right: ReadonlySet<string>): string[] =>
	right.size > left.size
		? [...right, ...[...left].filter((name) => !right.has(name))]
		: [...left, ...[...right].filter((name) => !left.has(name))];

/** The category score the engine computed for one rule list. */
const categoryScoreOf = (observations: readonly Observation[], category: string, scoring: ScoringConfig = RUBRIC): SignalResult => {
	const scored = scoreCategory(observations, category, scoring);

	return { score: scored.score, n: scored.n, hasEvidence: scored.items.length > 0, evidence: { observations: scored.n } };
};

/** Every property fact of a pair: one name observation and one type observation each. */
const propertyObservations = (
	a: EntityLike,
	b: EntityLike,
	ignoredMembers?: readonly string[],
	copiedElsewhere = false,
): Observation[] => {
	const left = memberNames(a, ignoredMembers);
	const right = memberNames(b, ignoredMembers);
	const out: Observation[] = [];
	for (const name of universeOf(left.properties, right.properties)) {
		const paired = left.properties.has(name) && right.properties.has(name);
		// A property both sides merely USE — typed with one imported declaration — is a
		// usage, not a copy: while nothing else of the pair agrees its name is
		// `notApplicable`; once the pair is a copy elsewhere (methods, values,
		// inheritance…), the declared-twice name is evidence again.
		const sharedUsage = paired && sameTypeIdentity(left.identities.get(name), right.identities.get(name));
		const nameState =
			sharedUsage && !copiedElsewhere
				? EVIDENCE_STATE.NotApplicable
				: paired
					? EVIDENCE_STATE.Match
					: EVIDENCE_STATE.Mismatch;
		out.push(
			observed(
				CATEGORY.Properties,
				RULE.PropertyName,
				nameState,
				sharedUsage && !copiedElsewhere ? 0 : paired ? 1 : 0,
				name,
			),
		);
		if (paired)
			out.push(
				typeObservation(name, String(left.types.get(name) ?? ""), String(right.types.get(name) ?? ""), sharedUsage),
			);
	}

	return out;
};

/** `properties`: the data-shape category, as the report paints it. */
const shapeScore = (a: EntityLike, b: EntityLike, opts?: { ignoredMembers?: readonly string[]; scoring?: ScoringConfig }): SignalResult => {
	const left = memberNames(a, opts?.ignoredMembers);
	const right = memberNames(b, opts?.ignoredMembers);
	const agreement = typeAgreement(left, right);
	const shared = overlaps(left.properties, right.properties);
	const result = categoryScoreOf(propertyObservations(a, b, opts?.ignoredMembers), CATEGORY.Properties, opts?.scoring ?? RUBRIC);

	return {
		...result,
		evidence: {
			jaccard: round(shared.jaccard),
			overlap: round(shared.overlap),
			typeAgreement: agreement.shared === 0 ? 1 : round(agreement.same.length / agreement.shared),
			genericShare: agreement.shared === 0 ? 0 : round(agreement.generic / agreement.shared),
			aCount: left.properties.size,
			bCount: right.properties.size,
			inter: shared.inter,
			union: shared.union,
			aTotal: left.total,
			bTotal: right.total,
		},
	};
};

export {
	categoryScoreOf,
	ignoredOf,
	memberNames,
	overlaps,
	pairMembers,
	propertyObservations,
	shapeScore,
	typeAgreement,
	typesAgree,
	universeOf,
	type MemberPair,
	type MemberView,
	type SignalResult,
};
