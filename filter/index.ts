"use strict";

// Applies the filter registry to raw matches.
//
// A filter is the user's INTENT expressed as code — a pair that is one
// declaration twice, a parent and its child, a user and the type it uses, a
// store and its own generated type, a pair the config declares as a known
// mirror. None of them looks at the score: a pair below the cut never reaches
// this module, and a kept pair is never re-scored here.
//
// Each filter is `{ name, test(match) }` (test returns a reason string when the
// match must be dropped, or null to keep it), or `{ name, makeTest(options) }`
// when it needs the rule's options.

import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";

import * as dropInheritance from "./inheritance";
import * as dropUsages from "./usages";
import * as dropStoreLinked from "./store-linked";
import * as dropSameSymbol from "./same-symbol";
import { isKnownDuplicate } from "./known-duplicates";

/** What a filter reads: the two sides of a verdict. */
type FilterMatch = { readonly a: EntityLike; readonly b: EntityLike };

/** The rule options a filter may need. */
type FilterOptions = { readonly knownDuplicates?: readonly (readonly string[])[] };

/** One filter module: a plain test, or a factory that binds the options. */
type FilterModule = {
	readonly name: string;
	readonly test?: (match: FilterMatch) => string | null;
	readonly makeTest?: (options: FilterOptions) => (match: FilterMatch) => string | null;
};

/** Two file sets the config declares as known mirrors excuse each other. */
const knownDuplicate: FilterModule = {
	name: "known-duplicate",
	makeTest: (options) => (match) =>
		isKnownDuplicate(match.a.sourceFile ?? "", match.b.sourceFile ?? "", options.knownDuplicates)
			? `known-duplicate: ${match.a.sourceFile} ↔ ${match.b.sourceFile}`
			: null,
};

const REGISTRY: readonly FilterModule[] = [dropInheritance, dropUsages, dropStoreLinked, dropSameSymbol, knownDuplicate];

/** Every kept match, and every dropped one with the filter that explained it. */
const applyFilters = <T extends FilterMatch>(matches: readonly T[], options: FilterOptions = {}) => {
	const tests = REGISTRY.map((module) => ({
		name: module.name,
		test: module.makeTest ? module.makeTest(options) : module.test,
	}));
	const kept: T[] = [];
	const dropped: (T & { reason: string; filter: string })[] = [];
	for (const match of matches) {
		let reason: string | null = null;
		let filter = "";
		for (const test of tests) {
			reason = test.test ? test.test(match) : null;
			if (reason !== null) {
				filter = test.name;
				break;
			}
		}
		if (reason === null) kept.push(match);
		else dropped.push({ ...match, reason, filter });
	}

	return { kept, dropped };
};

export { applyFilters, REGISTRY, type FilterMatch, type FilterOptions };
