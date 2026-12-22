"use strict";

// packages/entities-uniqueness/normalize/keys.ts — the ONE place the EU stream-2
// keys are produced (§2.6 step 3: "no value is duplicated in both streams").
// The keys are derived from the FINISHED projection (`EuRecordForm`) only:
//   eu:member:prop:<name>   — a property member;
//   eu:member:method:<name> — a method member;
//   eu:inherit:<Base>       — an `extends` base or an `implements` interface.
// The tap calls this at write time and `reindexFromStream1` calls it at L2
// reindex time (zero TS parsing): one derivation path, never two.

import { blake2b64 } from "@md-code/utils/hash/layer-hash";

import type { EuConfig } from "../config/schema.js";
import type { EuSpecCategory } from "../index/spec.js";
import { KEY_PREFIX } from "../index/spec.js";

/** One posting: the hashed key string and how many times the form holds it. */
export interface EuPosting {
	readonly keyHash: bigint;
	readonly count: number;
}

/** The projection fields the EU keys are derived from — a subset of `EuRecordForm`. */
export interface EuKeyedForm {
	readonly members: readonly { readonly kind: string; readonly name: string }[];
	readonly extends: readonly string[];
	readonly implements: readonly string[];
}

interface EuKeyBucket {
	readonly category: EuSpecCategory;
	readonly keyString: string;
	count: number;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is readonly string[] =>
	Array.isArray(value) && (value as readonly unknown[]).every((entry) => typeof entry === "string");

const isMember = (value: unknown): value is { readonly kind: string; readonly name: string } =>
	isRecord(value) && typeof value["kind"] === "string" && typeof value["name"] === "string";

const isKeyedForm = (value: unknown): value is EuKeyedForm =>
	isRecord(value) &&
	Array.isArray(value["members"]) &&
	(value["members"] as readonly unknown[]).every((member) => isMember(member)) &&
	isStringArray(value["extends"]) &&
	isStringArray(value["implements"]);

const pushKey = (list: EuKeyBucket[], category: EuSpecCategory, keyString: string): void => {
	const existing = list.find((key) => key.category === category && key.keyString === keyString);
	if (existing !== undefined) existing.count += 1;
	else list.push({ category, keyString, count: 1 });
};

/**
 * Derive the EU stream-2 postings from the finished projection (a decoded
 * `EuRecordForm`): member names by member kind and the inheritance bases.
 */
export const euPostingsOfForm = (form: unknown, _config: EuConfig): readonly EuPosting[] => {
	if (!isKeyedForm(form)) {
		throw new Error("euPostingsOfForm: the form is not an EU record projection");
	}
	const keys: EuKeyBucket[] = [];
	// Member keys: eu:member:prop:<name> / eu:member:method:<name>.
	for (const member of form.members) {
		const field = member.kind === "method" ? "method" : "prop";
		pushKey(keys, "member", `${KEY_PREFIX.member}:${field}:${member.name}`);
	}
	// Inheritance keys: eu:inherit:<Base>.
	for (const base of form.extends) pushKey(keys, "inherit", `${KEY_PREFIX.inherit}:${base}`);
	for (const iface of form.implements) pushKey(keys, "inherit", `${KEY_PREFIX.inherit}:${iface}`);
	return keys.map((key) => ({ keyHash: blake2b64(key.keyString), count: key.count }));
};
