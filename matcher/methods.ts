"use strict";

// MEMBERS: declared names — `properties` (names agreeing on canonical type) and `methods` (bare names, renames graded).

import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { GENERIC_TYPES } from "@md-code/entities-uniqueness/normalizer/index";
import { MEMBER_NOISE } from "@md-code/entities-uniqueness/constants";
import { normalizeTypeString } from "@md-code/utils/similarity/type-similarity";
import { fuzzyMatchSets } from "@md-code/utils/text/fuzzy";

type Member = { name?: string; type?: string };
type MemberEntity = { name?: string; properties?: Member[]; methods?: Member[] };
type MemberPair = { left: string; right: string; similarity: number; exact: boolean };
/** What the scores read about one entity: built once per entity, not per pair. */
type MemberView = { ignored: Set<string>; properties: Set<string>; methods: Set<string>; types: Map<string, string>; brands: Set<string>; total: number };

const round = (n: number): number => Math.round(n * 1000) / 1000;
/** Optionality and spacing are not part of a type: `string?` ≡ `string`. */
const typesAgree = (a: unknown, b: unknown): boolean => normalizeTypeString(a) === normalizeTypeString(b);
const ignoredSets = new WeakMap<readonly string[], Set<string>>();
const ignoredOf = (list: unknown): Set<string> => {
	if (!Array.isArray(list)) return new Set<string>();
	let set = ignoredSets.get(list);
	if (!set) ignoredSets.set(list, (set = new Set<string>(list)));
	return set;
};
const views = new WeakMap<object, MemberView>();
/** `brands` are boolean-literal fields (a nominal brand, not data); `total` counts before ignores. */
const viewOf = (entity: MemberEntity, ignored: Set<string>): MemberView => {
	const previous = views.get(entity);
	if (previous && previous.ignored === ignored) return previous;
	const named = (entity.properties ?? []).filter((property) => property && property.name);
	const methods = (entity.methods ?? []).filter((method) => method && method.name && !MEMBER_NOISE.includes(method.name));
	const kept = (list: Member[]) => list.filter((member) => !ignored.has(member.name));
	const view: MemberView = {
		ignored,
		properties: new Set(kept(named).map((property) => property.name)),
		methods: new Set(kept(methods).map((method) => method.name)),
		types: new Map(named.map((property) => [property.name, property.type])),
		brands: new Set(named.filter((property) => property.type === "true" || property.type === "false").map((p) => p.name)),
		total: named.length,
	};
	views.set(entity, view);
	return view;
};
const memberNames = (entity: MemberEntity, ignoredMembers?: readonly string[]): MemberView => viewOf(entity, ignoredOf(ignoredMembers));
/** Jaccard + overlap in one pass: both ratios, one intersection. */
const overlaps = (A: Set<string>, B: Set<string>) => {
	let inter = 0;
	for (const name of A) if (B.has(name)) inter += 1;
	const ratio = (top: number) => (A.size === 0 && B.size === 0 ? 1 : top === 0 ? 0 : inter / top);
	return { jaccard: ratio(A.size + B.size - inter), overlap: ratio(Math.min(A.size, B.size)), inter, union: A.size + B.size - inter };
};
/** The prefix every name of one side carries (`internalRepository` + `Fetch…`). */
const stripUniform = (names: readonly string[], T) => {
	if (names.length < T.ceremonyMinMethods) return null;
	let prefix = names[0];
	for (const name of names) while (!name.startsWith(prefix)) prefix = prefix.slice(0, -1);
	if (prefix.length < T.ceremonyPrefixMinLength) return null;
	const stripped = names.map((name) => name.slice(prefix.length))
		.map((tail) => (tail.length >= T.ceremonyPrefixMinLength ? tail[0].toLowerCase() + tail.slice(1) : ""));
	return stripped.every((name) => name.length > 0) ? { prefix, stripped } : null;
};
/** A uniform ceremony prefix is a recognized rename (`internalRepositoryFetchCustomer ≡ fetchCustomer`). */
const ceremonyOf = (A: readonly string[], B: readonly string[], T): { prefix: string; pairs: MemberPair[] } | null => {
	for (const [names, other, mirrored] of [[A, B, false], [B, A, true]] as const) {
		const found = stripUniform(names, T);
		if (!found || found.stripped.length !== other.length || !found.stripped.every((name) => other.includes(name))) continue;
		const pairs = found.stripped.map((name, at) => {
			const [left, right] = mirrored ? [name, names[at]] : [names[at], name];
			return { left, right, similarity: T.ceremonyPrefixSimilarity, exact: false };
		});
		return { prefix: found.prefix, pairs };
	}
	return null;
};
const pairMembers = (A: ReadonlySet<string>, B: ReadonlySet<string>, floor?: number): MemberPair[] => {
	const pairs = fuzzyMatchSets([...A], [...B], { floor: floor ?? DEFAULTS.tuning.methods.nearMissFloor });
	return pairs.length > 0 ? pairs : ceremonyOf([...A], [...B], DEFAULTS.tuning.methods)?.pairs ?? [];
};
/** Shared names split by type agreement (one name, two types, is not one field); `generic` counts placeholders. */
const typeFacts = (left: MemberView, right: MemberView) => {
	const same: string[] = [];
	const differ: string[] = [];
	let generic = 0;
	for (const [name, type] of left.types) {
		if (!right.types.has(name)) continue;
		const other = right.types.get(name);
		if (typesAgree(type, other)) same.push(name);
		else differ.push(name);
		if (GENERIC_TYPES.has(type) || GENERIC_TYPES.has(other)) generic += 1;
	}
	return { same, differ, shared: same.length + differ.length, generic };
};
/** `methods`: name overlap, with near-miss renames graded instead of dropped. */
const score = (a: MemberEntity, b: MemberEntity, opts?) => {
	const o = opts ?? {};
	const T = { ...DEFAULTS.tuning.methods, ...((o.tuning || {}).methods || {}) };
	const A = viewOf(a, ignoredOf(o.ignoredMembers)).methods;
	const B = viewOf(b, ignoredOf(o.ignoredMembers)).methods;
	if (A.size === 0 || B.size === 0) return { score: 0, hasEvidence: false, evidence: { jaccard: 0, overlap: 0, aCount: 0, bCount: 0 } };
	let { jaccard, overlap } = overlaps(A, B);
	let nearMiss = 0, sharedPrefix = "";
	// No exact overlap: the graded pairing of a rename (`fetchTirket` ↔ `fetchTicket`) is the only evidence left.
	if (jaccard === 0) {
		const ceremony = ceremonyOf([...A], [...B], T);
		const pairs: MemberPair[] = ceremony?.pairs ?? pairMembers(A, B, T.nearMissFloor);
		const weight = pairs.reduce((sum: number, pair) => sum + pair.similarity, 0);
		if (weight > 0) {
			jaccard = weight / (A.size + B.size - weight);
			overlap = weight / Math.min(A.size, B.size);
			nearMiss = pairs.filter((pair) => !pair.exact).length;
			if (ceremony) sharedPrefix = ceremony.prefix;
		}
	}
	const evidence: Record<string, number | string> = { jaccard: round(jaccard), overlap: round(overlap), aCount: A.size, bCount: B.size };
	if (nearMiss > 0) evidence.nearMiss = nearMiss;
	if (sharedPrefix) evidence.sharedPrefix = sharedPrefix;
	return { score: T.jaccardWeight * jaccard + T.overlapWeight * overlap, hasEvidence: true, evidence };
};
/** `properties`: name overlap discounted by type disagreement, then for cheap overlap (tiny union, placeholders, one field, a two-field body, a brand). */
const shapeScore = (a: MemberEntity, b: MemberEntity, opts?) => {
	const o = opts ?? {};
	const T = { ...DEFAULTS.tuning.properties, ...((o.tuning || {}).properties || o.tuning || {}) };
	const left = viewOf(a, ignoredOf(o.ignoredMembers));
	const right = viewOf(b, ignoredOf(o.ignoredMembers));
	const A = left.properties;
	const B = right.properties;
	if (A.size === 0 || B.size === 0) return { score: 0, hasEvidence: false, evidence: { jaccard: 0, overlap: 0, typeAgreement: 0, aCount: 0, bCount: 0 } };
	const { jaccard, overlap, inter, union } = overlaps(A, B);
	const { same, shared, generic } = typeFacts(left, right);
	const typeAgreement = shared === 0 ? 1 : same.length / shared;
	const genericShare = shared === 0 ? 0 : generic / shared;
	const brandsDiffer = left.brands.size + right.brands.size > 0 &&
		([...left.brands].some((name) => !right.brands.has(name)) || [...right.brands].some((name) => !left.brands.has(name)));
	let value = (T.jaccardWeight * jaccard + T.overlapWeight * overlap) * (1 - T.typeDiscount * (1 - typeAgreement));
	const identicalShape = jaccard >= 1 && overlap >= 1 && typeAgreement >= 1;
	// A tiny union overlaps by accident; a two-field body stays cheap even identical.
	if (union < T.smallShapeUnion && value > 0 && (!identicalShape || union <= T.tinyShapeMaxFields))
		value *= 1 - (T.smallShapeDiscount * (T.smallShapeUnion - union)) / T.smallShapeUnion;
	// Placeholder types weaken name agreement — unless the shapes are byte-identical.
	if (genericShare > 0 && value > 0 && !identicalShape) value *= 1 - T.genericShapeDiscount * genericShare;
	if (inter === 1 && value > 0) value *= T.singleSharedDiscount;
	if (left.total <= T.tinyShapeMaxFields && right.total <= T.tinyShapeMaxFields && value > 0 &&
		!(a.methods ?? []).length && !(b.methods ?? []).length) value *= T.tinyShapeDiscount;
	if (brandsDiffer && value > 0) value *= 1 - T.brandDiscount;
	const evidence = { jaccard: round(jaccard), overlap: round(overlap), typeAgreement: round(typeAgreement), genericShare: round(genericShare), aCount: A.size, bCount: B.size, inter, union, aTotal: left.total, bTotal: right.total, brandsDiffer };
	return { score: value, hasEvidence: true, evidence };
};
export { ignoredOf, memberNames, overlaps, pairMembers, score, shapeScore, typeFacts, typesAgree };
