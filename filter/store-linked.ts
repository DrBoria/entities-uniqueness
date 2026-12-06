"use strict";

// drop-store-linked — a framework store generates an instance type
// (`Instance<typeof Model>`). That type is the store's own output: comparing it
// against the store, or against another generated type of the same store, is not
// a hand-written duplicate.
//
// It deliberately does NOT drop a hand-written type whose shape copies a store
// model — that shape is exactly what the properties rules report.

import type { EntityLike } from "@md-code/entities-uniqueness/matcher/types";

const isGenerated = (entity: EntityLike): boolean => entity.generated === true;

const test = (match: { readonly a: EntityLike; readonly b: EntityLike }): string | null => {
	const { a, b } = match;
	if (!a || !b) return null;
	if (isGenerated(a) && b.storeModel === true) return "a is the generated type of store model b";
	if (isGenerated(b) && a.storeModel === true) return "b is the generated type of store model a";
	if (isGenerated(a) && isGenerated(b) && a.modelName === b.modelName) return "both are generated types of the same store model";

	return null;
};

export const name = "drop-store-linked";
export { test };
