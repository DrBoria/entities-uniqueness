"use strict";

// drop-usages — if one entity imports or directly references the other by name,
// they are in a composition/dependency relationship, not a duplicate. Two
// entities where A uses B are expected to differ; flagging them is noise.

import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";

const mentions = (entity: EntityLike, other: string): boolean =>
	Boolean(entity.uses?.includes(other) || entity.imports?.includes(other));

const test = (match: { readonly a: EntityLike; readonly b: EntityLike }): string | null => {
	const a = match.a;
	const b = match.b;
	if (!a || !b || !a.name || !b.name || a.name === b.name) return null;
	if (mentions(a, b.name)) return `usage: ${a.name} uses ${b.name}`;
	if (mentions(b, a.name)) return `usage: ${b.name} uses ${a.name}`;

	return null;
};

export const name = "drop-usages";
export { test };
