"use strict";

// drop-same-symbol — two entities that resolve to the SAME declaration are two
// references to one type, not two duplicates.
//
// The identity is captured at normalization (`resolvedDeclaration`, an opaque
// `id` token hashing the declaring file + position, see normalizer/extract.ts)
// through the type checker, so renamed imports, re-exports and
// `import("./x").Foo` qualified names all collapse to the one declaration they
// name. This is also what drops a bare alias (`type X = Y`) that resolves to its
// target: nothing else compares the two. No declaring path enters the form.

import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";

const sameSymbol = (a: EntityLike | null | undefined, b: EntityLike | null | undefined): boolean => {
	const left = a?.resolvedDeclaration;
	const right = b?.resolvedDeclaration;
	if (!left || !right) return false;

	return left.id === right.id;
};

const test = (match: { readonly a: EntityLike; readonly b: EntityLike }): string | null => {
	if (!sameSymbol(match.a, match.b)) return null;
	const declaration = match.a.resolvedDeclaration;
	const where = declaration ? declaration.id : "one declaration";

	return `same declaration: ${match.a.name} and ${match.b.name} both resolve to ${where} (usage, not a duplicate)`;
};

export const name = "drop-same-symbol";
export { sameSymbol, test };
