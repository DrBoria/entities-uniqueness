"use strict";

// ── SHARED USAGE: ONE IMPORTED DECLARATION UNDER TWO PROPERTIES ─────────────
//
// Two entities that both declare a property typed with the SAME foreign
// declaration (`client: OpenAI` in two classes) USE one type. The shared usage
// lowers the evidence volume — the name of such a property counts only while the
// pair is a copy elsewhere — it does not excuse a shape that is declared twice.
// The identity is captured by the normalizer (`typeIdentity`, the same opaque `id`
// token shape as `resolvedDeclaration`), so renamed imports and re-exports collapse
// to the one declaration they name. No declaring path enters the stored form.

import type { MemberView } from "@md-code/entities-uniqueness/matcher/properties";
import type { TypeIdentity } from "@md-code/entities-uniqueness/matcher/types";

/** The key two identities must share to be one declaration. */
const identityKeyOf = (identity: TypeIdentity | null | undefined): string | null =>
	identity === null || identity === undefined ? null : identity.id;

/** Do both sides name ONE declaration? A missing identity never agrees. */
const sameTypeIdentity = (left: TypeIdentity | null | undefined, right: TypeIdentity | null | undefined): boolean => {
	const one = identityKeyOf(left);

	return one !== null && one === identityKeyOf(right);
};

// A type string as a reader reads it: ts-morph spells a resolved import as
// `import("/abs/path").Name`. The path names the machine that ran the scan, so it
// never reaches a message, an id or the page — the imported NAME does.
const readableType = (text: string): string =>
	text.replace(/import\("[^"]*"\)\./gu, "").replace(/import\("[^"]*"\)/gu, "import");

/** The readable names of the shared imported types of a pair, unique and sorted. */
const excludedTypeNames = (left: MemberView, right: MemberView): readonly string[] => {
	const names = new Set<string>();
	for (const name of left.properties) {
		if (!right.properties.has(name)) continue;
		if (!sameTypeIdentity(left.identities.get(name), right.identities.get(name))) continue;
		const text = readableType(String(left.types.get(name) ?? "")).trim();
		if (text !== "") names.add(text);
	}

	return [...names].sort();
};

export { excludedTypeNames, identityKeyOf, sameTypeIdentity };
