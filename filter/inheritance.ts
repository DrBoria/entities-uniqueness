"use strict";

// drop-inheritance — if one entity extends or implements the other, they are
// parent/child, not duplicates. A subclass is *expected* to look like its base
// plus more; flagging it as a duplicate is a false positive.
//
// `extends` arrives as a string when an entity has one base, so the comparison
// goes through `basesOf` — the one place that normalises it. An `includes` on a
// raw string matched SUBSTRINGS of a base name, and a spread split one base into
// characters.

import { basesOf } from "@md-code/entities-uniqueness/matcher/inheritance";
import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";

/** The names one side reuses, `extends` and `implements` alike. */
const heritageOf = (entity: EntityLike): readonly string[] => basesOf(entity);

const test = (match: { readonly a: EntityLike; readonly b: EntityLike }): string | null => {
	const a = match.a;
	const b = match.b;
	if (!a || !b || !a.name || !b.name || a.name === b.name) return null;
	if (heritageOf(a).includes(b.name)) return `inheritance: ${a.name} extends ${b.name}`;
	if (heritageOf(b).includes(a.name)) return `inheritance: ${b.name} extends ${a.name}`;

	return null;
};

export const name = "drop-inheritance";
export { test };
