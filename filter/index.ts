"use strict";

// Applies the filter registry to raw matches.
//
// Each filter is either a plain `{ name, test(match) }` (test returns a reason
// string when the match must be dropped, or null to keep it) or a factory
// `{ name, makeTest(tuning) }` that produces such a test from the tuning.
// A match survives only if no filter rejects it.

import * as dropInheritance from "./inheritance";
import * as dropUsages from "./usages";
import * as dropStoreLinked from "./store-linked";
import * as frameworkResidual from "./framework-residual";
import * as dropSameSymbol from "./same-symbol";
import { isKnownDuplicate } from "./known-duplicates";

// C39: two file sets declared in `knownDuplicates: [[globA, globB], ...]` are allowed to
// mirror each other; the list travels with the filter tuning (index/worker.ts, index/workflow.ts).
const knownDuplicate = {
	name: "known-duplicate",
	makeTest: (tuning) => (match) =>
		isKnownDuplicate(match.a.sourceFile, match.b.sourceFile, (tuning || {}).knownDuplicates)
			? `known-duplicate: ${match.a.sourceFile} ↔ ${match.b.sourceFile}`
			: null,
};

const REGISTRY: any[] = [dropInheritance, dropUsages, dropStoreLinked, frameworkResidual, dropSameSymbol, knownDuplicate];

const applyFilters = (matches, { tuning }: any = {}) => {
	const tests = REGISTRY.map((f) => ({
		name: f.name,
		test: typeof f.makeTest === "function" ? f.makeTest(tuning) : f.test,
	}));

	const kept = [];
	const dropped = [];
	for (const match of matches || []) {
		let reason = null;
		let filter = null;
		for (const t of tests) {
			const r = t.test(match);
			if (r) {
				reason = r;
				filter = t.name;
				break;
			}
		}
		if (reason) dropped.push({ ...match, reason, filter });
		else kept.push(match);
	}

	return { kept, dropped };
};

export { applyFilters, REGISTRY };
