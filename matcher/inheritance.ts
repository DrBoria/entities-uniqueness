"use strict";

// ── INHERITANCE: the bases a type already reuses ───────────────────────────
//
// The compared set is `extends ∪ implements`, written as BARE names with the
// generics stripped (`EntityStore<User>` → `EntityStore`) and closed
// TRANSITIVELY over the scanned entities: `A extends Mid`, `Mid extends Base`
// and `B extends Base` share `Base`. A base only one side names is a mismatch.
//
// `extends` arrives as a single string when an entity has one base and as an
// array when it has several — `basesOf` is the ONE place that normalises it, so
// a single base is never spread into characters again.
//
// An alias (`type X = Y`) shares no base with its target: its own rule reports
// "this side IS that declaration".

import { scoreCategory } from "@md-code/utils/evidence/scoring";
import type { Observation, ScoringConfig } from "@md-code/utils/evidence/scoring";

import { RUBRIC } from "@md-code/entities-uniqueness/config/defaults";
import { CATEGORY, EVIDENCE_STATE, RULE } from "@md-code/entities-uniqueness/constants";
import { observed } from "@md-code/entities-uniqueness/matcher/types";
import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";
import type { SignalResult } from "@md-code/entities-uniqueness/matcher/methods";

/** One name as a list: `null` is nothing, a string is one name, an array is many. */
const listOf = (value: unknown): readonly string[] => {
	if (value === null || value === undefined) return [];
	if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);

	return typeof value === "string" && value.length > 0 ? [value] : [];
};

/** `EntityStore<User>` → `EntityStore`: the heritage fact is the bare name. */
const baseName = (text: string): string =>
	String(text)
		.replace(/<[\s\S]*$/, "")
		.trim();

/** Direct heritage names of one entity (extends ∪ implements), bare names. */
const directHeritage = (entity: EntityLike): string[] =>
	[...listOf(entity?.extends), ...listOf(entity?.implements)].map(baseName).filter((name) => name.length > 0);

/** Every base one entity names, normalised to a list — the fix for `extends` as a string. */
const basesOf = (entity: EntityLike): string[] => [...new Set(directHeritage(entity))];

/** Entities by bare name — a base is written without its path. */
const byNameIndex = (entities: readonly EntityLike[]): Map<string, EntityLike[]> => {
	const index = new Map<string, EntityLike[]>();
	for (const entity of entities ?? []) {
		if (!entity || !entity.name) continue;
		const known = index.get(entity.name);
		if (known) known.push(entity);
		else index.set(entity.name, [entity]);
	}

	return index;
};

/** The transitive closure of one entity's bases (its own name is not a base). */
const closureOf = (entity: EntityLike, index: Map<string, EntityLike[]>, seen = new Set<string>()): Set<string> => {
	const bases = new Set<string>();
	for (const base of directHeritage(entity)) {
		if (seen.has(base)) continue;
		seen.add(base);
		bases.add(base);
		for (const declaration of index.get(base) ?? []) for (const up of closureOf(declaration, index, seen)) bases.add(up);
	}

	return bases;
};

/** An entity index plus a memoised closure per entity. */
type HeritageContext = {
	readonly index: Map<string, EntityLike[]>;
	readonly closure: (entity: EntityLike) => ReadonlySet<string>;
};

const createHeritageContext = (entities: readonly EntityLike[]): HeritageContext => {
	const index = byNameIndex(entities);
	const closures = new Map<EntityLike, ReadonlySet<string>>();
	const closure = (entity: EntityLike): ReadonlySet<string> => {
		let bases = closures.get(entity);
		if (!bases) {
			bases = closureOf(entity, index);
			closures.set(entity, bases);
		}

		return bases;
	};

	return { index, closure };
};

const contexts = new WeakMap<readonly EntityLike[], HeritageContext>();

/** The context of one entity list, built once. */
const contextFor = (entities: readonly EntityLike[]): HeritageContext => {
	let context = contexts.get(entities);
	if (!context) {
		context = createHeritageContext(entities);
		contexts.set(entities, context);
	}

	return context;
};

/** The bases of one side: its transitive closure when the corpus is known. */
const basesFor = (entity: EntityLike, context?: HeritageContext | null): Set<string> =>
	new Set<string>(context ? context.closure(entity) : closureOf(entity, new Map<string, EntityLike[]>()));

/** Each side's closure PLUS its own name when the other side descends from it. */
const effectiveHeritage = (a: EntityLike, b: EntityLike, entities?: readonly EntityLike[]): { A: Set<string>; B: Set<string> } => {
	const context = entities ? contextFor(entities) : null;
	const A = basesFor(a, context);
	const B = basesFor(b, context);
	if (a?.name && B.has(a.name)) A.add(a.name);
	if (b?.name && A.has(b.name)) B.add(b.name);

	return { A, B };
};

/** Which side is the alias and which is the target, or `null`. */
const aliasFact = (a: EntityLike, b: EntityLike): { alias: EntityLike; target: EntityLike } | null => {
	if (a.aliasOf && a.aliasOf === b.name) return { alias: a, target: b };
	if (b.aliasOf && b.aliasOf === a.name) return { alias: b, target: a };

	return null;
};

/** Shared bases, one observation per base of the larger side, plus the alias fact. */
const inheritanceObservations = (a: EntityLike, b: EntityLike, context?: HeritageContext | null): Observation[] => {
	const A = basesFor(a, context);
	const B = basesFor(b, context);
	const universe = B.size > A.size ? [...B, ...[...A].filter((name) => !B.has(name))] : [...A, ...[...B].filter((name) => !A.has(name))];
	const out: Observation[] = [];
	for (const base of universe) {
		const paired = A.has(base) && B.has(base);
		out.push(observed(CATEGORY.Inheritance, RULE.Base, paired ? EVIDENCE_STATE.Match : EVIDENCE_STATE.Mismatch, paired ? 1 : 0, base));
	}
	if (aliasFact(a, b)) out.push(observed(CATEGORY.Inheritance, RULE.Alias, EVIDENCE_STATE.Match, 1, "alias"));

	return out;
};

/** `inheritance`: the shared-base category, as the report paints it. */
const score = (
	a: EntityLike,
	b: EntityLike,
	opts?: { heritageContext?: HeritageContext; entities?: readonly EntityLike[]; scoring?: ScoringConfig },
): SignalResult => {
	const context = opts?.heritageContext ?? (opts?.entities ? contextFor(opts.entities) : null);
	const observations = inheritanceObservations(a, b, context);
	const scored = scoreCategory(observations, CATEGORY.Inheritance, opts?.scoring ?? RUBRIC);
	const A = basesFor(a, context);
	const B = basesFor(b, context);
	const alias = aliasFact(a, b);

	return {
		score: scored.score, n: scored.n,
		hasEvidence: scored.items.length > 0,
		evidence: { observations: scored.n,
			aHeritage: [...A],
			bHeritage: [...B],
			shared: [...A].filter((name) => B.has(name)),
			alias: alias ? { alias: alias.alias.name, target: alias.target.name } : null,
		},
	};
};

export {
	aliasFact,
	baseName,
	basesOf,
	basesFor,
	byNameIndex,
	closureOf,
	createHeritageContext,
	directHeritage,
	effectiveHeritage,
	inheritanceObservations,
	score,
	type HeritageContext,
};
