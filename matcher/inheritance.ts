"use strict";

// INHERITANCE: the raw `extends` / `implements` facts of two entities — do they
// share a base, or is one an ALIAS of the other?
//
// The sets are compared as their TRANSITIVE closure over the scanned entities:
// `A extends Mid`, `Mid extends Base` and `B extends Base` share Base even
// though their direct `extends` differ. A base is written as a bare name
// (`EntityStore<User>` → `EntityStore`) and resolved by name across the project,
// so heritage stays a name-level fact, not a file-level one. A `type X = Y`
// alias is the strongest heritage fact there is: X carries no shape of its own,
// it IS Y — reuse, not duplication, and the decision-maker says so.

import { jaccard } from "@md-code/utils/collection";

/** The heritage facts one entity carries: bases by name, and an alias target. */
type Heritable = { id?: string; name?: string; extends?: unknown; implements?: unknown; aliasOf?: string };

const listOf = (value: unknown): unknown[] => (value == null ? [] : Array.isArray(value) ? value : [value]);

/** `EntityStore<User>` → `EntityStore`: the heritage fact is the bare name. */
const baseName = (text: string): string =>
	String(text)
		.replace(/<[\s\S]*$/, "")
		.trim();

/** Direct heritage names of one entity (extends ∪ implements), bare names. */
const directHeritage = (entity: Heritable): string[] =>
	[...listOf(entity?.extends), ...listOf(entity?.implements)]
		.filter((name): name is string => typeof name === "string" && name.length > 0)
		.map(baseName);

/** Entities by bare name — a base is written without its path, so a name in
 *  several files resolves to every declaration. */
const byNameIndex = (entities: readonly Heritable[]): Map<string, Heritable[]> => {
	const index = new Map<string, Heritable[]>();
	for (const entity of entities ?? []) {
		if (!entity || !entity.name) continue;
		index.set(entity.name, [...(index.get(entity.name) ?? []), entity]);
	}
	return index;
};

/** The transitive closure of one entity's bases (its own name is not a base). */
const closureOf = (entity: Heritable, index: Map<string, Heritable[]>, seen = new Set<string>()): Set<string> => {
	const bases = new Set<string>();
	for (const base of directHeritage(entity)) {
		if (seen.has(base)) continue;
		seen.add(base);
		bases.add(base);
		for (const declaration of index.get(base) ?? []) for (const up of closureOf(declaration, index, seen)) bases.add(up);
	}
	return bases;
};

/** A per-run context: the index built once, plus a memoised closure per entity
 *  (the closure of an entity never depends on the pair it is scored in). */
const createHeritageContext = (entities: readonly Heritable[]) => {
	const index = byNameIndex(entities);
	const closures = new Map<Heritable, Set<string>>();
	const closure = (entity: Heritable): Set<string> => {
		let bases = closures.get(entity);
		if (!bases) closures.set(entity, (bases = closureOf(entity, index)));
		return bases;
	};
	return { index, closure };
};

type HeritageContext = { index: Map<string, Heritable[]>; closure: (entity: Heritable) => Set<string> };

const contexts = new WeakMap<readonly Heritable[], HeritageContext>();
const contextFor = (entities: readonly Heritable[]): HeritageContext | null => {
	if (!Array.isArray(entities)) return null;
	let context = contexts.get(entities);
	if (!context) contexts.set(entities, (context = createHeritageContext(entities)));
	return context;
};

/** Effective heritage of a pair: each side's transitive bases PLUS its own name
 *  when the other side descends from it (a parent and its child share the parent). */
const effectiveHeritage = (a: Heritable, b: Heritable, ctxOrEntities?: HeritageContext | readonly Heritable[]): { A: Set<string>; B: Set<string> } => {
	const context = !ctxOrEntities ? null : "closure" in ctxOrEntities ? ctxOrEntities : contextFor(ctxOrEntities);
	const A = new Set<string>(context ? context.closure(a) : closureOf(a, new Map<string, Heritable[]>()));
	const B = new Set<string>(context ? context.closure(b) : closureOf(b, new Map<string, Heritable[]>()));
	if (a?.name && B.has(a.name)) A.add(a.name);
	if (b?.name && A.has(b.name)) B.add(b.name);
	return { A, B };
};

const heritageSet = (entity: Heritable): Set<string> => new Set<string>(listOf(entity.extends).concat(listOf(entity.implements)).map(String));

/** Which side is the alias and which is the target, or `null`. */
const aliasFact = (a: Heritable, b: Heritable): { alias: Heritable; target: Heritable } | null => {
	if (a.aliasOf && a.aliasOf === b.name) return { alias: a, target: b };
	if (b.aliasOf && b.aliasOf === a.name) return { alias: b, target: a };
	return null;
};

/** `inheritance`: shared bases (graded), or an alias (full agreement). */
const score = (a: Heritable, b: Heritable, opts?) => {
	const o = opts ?? {};
	const context = o.heritageContext ?? o.entities ?? null;
	const effective = context ? effectiveHeritage(a, b, context) : null;
	const A = effective ? effective.A : heritageSet(a);
	const B = effective ? effective.B : heritageSet(b);
	const alias = aliasFact(a, b);
	if (A.size === 0 && B.size === 0 && alias === null)
		return { score: 0, hasEvidence: false, evidence: { aHeritage: [], bHeritage: [], shared: [], alias: null } };
	const shared = [...A].filter((name) => B.has(name));
	return {
		score: alias ? 1 : jaccard([...A], [...B]),
		hasEvidence: true,
		evidence: {
			aHeritage: [...A],
			bHeritage: [...B],
			shared,
			alias: alias ? { alias: alias.alias.name, target: alias.target.name } : null,
		},
	};
};

export { aliasFact, byNameIndex, closureOf, createHeritageContext, directHeritage, effectiveHeritage, score };
