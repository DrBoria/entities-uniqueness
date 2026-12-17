"use strict";

// THE FILTER: the pairs to judge, and every rejection, answered BEFORE the
// matchers see a pair. It runs after normalization and before matching:
//
//   · the comparable corpus is assembled from the normalized entities;
//   · the pairs are joined by their shared signs, capped per entity;
//   · alias pairs (`type X = Y`) are added to the same list;
//   · a pair of one declaration twice, a parent and its child, a user and the
//     type it uses, a store and its own generated type, a pair the config
//     declares as a known mirror — every one of them is refused HERE.
//
// No filter is a hidden threshold: each answers what the two entities ARE, never
// how similar they look. The kept pairs are the matchers' whole input.

import { inAnyFolder } from "@md-code/entities-uniqueness/config/paths";
import type { NormalizedEntity, NormalizedFileData } from "@md-code/entities-uniqueness/normalizer/types";

import * as dropInheritance from "./inheritance";
import * as dropUsages from "./usages";
import * as dropStoreLinked from "./store-linked";
import * as dropSameSymbol from "./same-symbol";
import { isKnownDuplicate } from "./known-duplicates";
import { pairsToCompare, signRowsOf } from "./pairs";
import type { Pair, PairLimits, SignRow } from "./pairs";

/** The comparable corpus of one run: every normalized entity, once. */
export interface Corpus {
	readonly files: readonly string[];
	readonly entities: readonly NormalizedEntity[];
}

/** One pair the filter set aside: the two sides, the filter that refused it and its sentence. */
export interface Dropped {
	readonly a: NormalizedEntity;
	readonly b: NormalizedEntity;
	readonly filter: string;
	readonly reason: string;
}

/** What the filter answers: the pairs the matchers may read, and the pairs it set aside. */
export interface Filtered {
	readonly corpus: Corpus;
	readonly kept: readonly Pair[];
	readonly dropped: readonly Dropped[];
}

/** Everything the filter reads: the rule's options and the pair join's limits. */
export interface FilterOptions {
	readonly ignoredMembers: readonly string[];
	readonly knownDuplicates: readonly (readonly string[])[];
	readonly canonFolders: readonly string[];
	readonly limits: PairLimits;
}

/** A filter reads the two sides and returns a reason to drop them, or null to keep them. */
interface FilterModule {
	readonly name: string;
	test(pair: { readonly a: NormalizedEntity; readonly b: NormalizedEntity }): string | null;
}

/** Two file sets the config declares as known mirrors excuse each other. */
const knownDuplicate = (options: FilterOptions): FilterModule => ({
	name: "known-duplicate",
	test: (pair) =>
		isKnownDuplicate(pair.a.sourceFile, pair.b.sourceFile, options.knownDuplicates)
			? `known-duplicate: ${pair.a.sourceFile} ↔ ${pair.b.sourceFile}`
			: null,
});

const REGISTRY: readonly FilterModule[] = [dropInheritance, dropUsages, dropStoreLinked, dropSameSymbol] as readonly FilterModule[];

/** The corpus: every normalized entity, in file order. */
const corpusOf = (files: readonly NormalizedFileData[]): Corpus => ({
	files: files.map((file) => file.path),
	entities: files.flatMap((file) => file.entities),
});

/**
 * A pair's sides in the one order a message reads: the copy is side A. A canon
 * folder's declaration is the answer, not the problem, so it never prints.
 */
const ordered = (pair: Pair, canonFolders: readonly string[]): Pair => {
	const aCanon = inAnyFolder(pair.a.sourceFile, canonFolders);
	const bCanon = inAnyFolder(pair.b.sourceFile, canonFolders);

	return aCanon && !bCanon ? { ...pair, a: pair.b, b: pair.a } : pair;
};

/** The pairs of one corpus: the sign join, the alias pairs, and the canon ordering. */
const pairsOf = (corpus: Corpus, options: FilterOptions): Pair[] => {
	const ignored = new Set<string>(options.ignoredMembers);
	const rows: SignRow[] = [];
	for (const entity of corpus.entities) rows.push(...signRowsOf(entity, ignored));

	return pairsToCompare(corpus.entities, rows, {
		ignoredMembers: options.ignoredMembers,
		limits: options.limits,
	}).map((pair) => ordered(pair, options.canonFolders));
};

/** The pair chain: the first filter with a reason wins; a known duplicate excuses the pair. */
const applyFilters = (pairs: readonly Pair[], options: FilterOptions): { kept: Pair[]; dropped: Dropped[] } => {
	const chain: readonly FilterModule[] = [...REGISTRY, knownDuplicate(options)];
	const kept: Pair[] = [];
	const dropped: Dropped[] = [];
	for (const pair of pairs) {
		let hit: { filter: string; reason: string } | null = null;
		for (const filter of chain) {
			const reason = filter.test(pair);
			if (reason !== null) {
				hit = { filter: filter.name, reason };
				break;
			}
		}
		if (hit === null) kept.push(pair);
		else dropped.push({ a: pair.a, b: pair.b, filter: hit.filter, reason: hit.reason });
	}

	return { kept, dropped };
};

/** THE WHOLE REJECTION STEP, after normalization and before the matchers. */
const filterOf = (files: readonly NormalizedFileData[], options: FilterOptions): Filtered => {
	const corpus = corpusOf(files);
	const { kept, dropped } = applyFilters(pairsOf(corpus, options), options);

	return { corpus, kept, dropped };
};

export { applyFilters, corpusOf, filterOf, ordered, pairsOf, REGISTRY };
export type { Pair, PairLimits } from "./pairs";
