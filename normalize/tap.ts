"use strict";

// packages/entities-uniqueness/normalize/tap.ts — the EU product's tap (§1.2, §2.3
// step 3: "one SourceFile — one normal form — four projections").
//
// The tap is a `NormalizerTap<EuConfig>`: it PROJECTS the finished normal form.
// The level-1 codec of `@md-code/utils` built every piece once (§1.2), and the
// tap reads the entity pieces from the `NormalizedFile`:
//   entity pieces — `CanonicalEntityShape` (class/interface/type-alias/object-literal).
//
// Stream 1 — the record form: the entity's name, kind, members, inheritance.
// Stream 2 — the keys derived from that form by `euPostingsOfForm` (`./keys.ts`),
// the ONE place the EU keys are produced (§2.6 step 3).

import type { TypeChecker } from "ts-morph";
import type { EmittedRecord, NormalizedFile, NormalizerTap } from "@md-code/eslint-plugin/rule/types";
import type { OriginSpan } from "@md-code/utils/normalize";
import type { CanonicalEntityShape } from "@md-code/utils/normalize/ast";

import { EU_NAMESPACE, EU_READS } from "../config/schema.js";
import type {EuConfig} from "../config/schema.js";
import { euPostingsOfForm } from "./keys.js";

// --- the record the tap emits -----------------------------------------------------

/** The projection of one entity piece for the EU product. */
export interface EuRecordForm {
	readonly localKey: string;
	/** The declared name of the entity, as the source wrote it. */
	readonly name: string;
	readonly lineStart: number;
	readonly lineEnd: number;
	readonly lines: { readonly start: number; readonly end: number };
	readonly kindCode: number;
	readonly entityKind: string;
	/** Where the entity declaration itself was written (§5.0: the place the
	 * name and the inheritance observations carry; the codec's span of the name). */
	readonly origin?: OriginSpan;
	readonly members: readonly {
		readonly kind: string;
		readonly name: string;
		readonly optional: boolean;
		readonly readonly: boolean;
		readonly type: string;
		/** Runtime literal of an object-literal/enum member, when written (§6 item 12). */
		readonly value?: string | number | boolean | null;
		/** The element's own origin (§5.0: the place its member observations
		 * carry; the codec's span of the member name). Absent when the codec gave none. */
		readonly origin?: OriginSpan;
	}[];
	readonly extends: readonly string[];
	readonly implements: readonly string[];
	/** The framework the entity came from (`framework` tag of the framework-resolver slice). */
	readonly framework?: string;
	/** True when the entity IS a framework store model (`storeModel`). */
	readonly storeModel?: boolean;
	/** True when the entity is the store's GENERATED type (`generated`, e.g. `type X = Instance<typeof Model>`). */
	readonly generated?: boolean;
	/** The model name a generated type belongs to (`modelName`). */
	readonly modelName?: string | null;
}

export interface EuEmittedRecord extends EmittedRecord {
	readonly stream1Form: EuRecordForm;
}

// `framework`, `storeModel`, `generated` and `modelName` are OPTIONAL on the
// form: the entity codec's `CanonicalEntityShape` carries no framework data, so
// this tap leaves them unset. The data source they name is the framework
// resolver slice — a tap that re-tags each record with the framework it was
// detected in (§1.6) fills them; until that slice lands every record is
// framework-free, and the store-linked filter has nothing to test. This is not
// a stub: the filter refuses on data it was given, and the fields are filled by
// the resolver slice named here.

// --- the tap ------------------------------------------------------------------------

/**
 * The EU tap: from one SourceFile to the records of every entity piece.
 * The entity codec (`entityToCanonicalShape`) built the shape — the tap reads
 * it from the `NormalizedFile` and projects it into the record form and the
 * posting keys (§2.3 step 3).
 */
export const euNormalizerTap: NormalizerTap<EuConfig> = {
	namespace: EU_NAMESPACE,
	needsTypeChecker: true,
	extract: (
		file: NormalizedFile,
		_checker: TypeChecker | null,
		config: EuConfig,
	): readonly EmittedRecord[] => {
		const records: EuEmittedRecord[] = [];

		for (const piece of file.pieces) {
			if (!EU_READS.includes(piece.sourceKind)) continue;
			// Entity pieces hold CanonicalEntityShape.
			if (piece.canonical === null || typeof piece.canonical !== "object") continue;
			const shape = piece.canonical as CanonicalEntityShape;
			if (!("members" in shape)) continue;

			const form: EuRecordForm = {
				localKey: piece.localKey,
				name: piece.name,
				lineStart: piece.lineStart,
				lineEnd: piece.lineEnd,
				lines: { start: piece.lineStart, end: piece.lineEnd },
				kindCode: piece.kindCode,
				entityKind: shape.kind,
				origin: shape.origin,
				members: shape.members.map((m) => ({
					kind: m.kind,
					name: m.name,
					optional: m.optional,
					readonly: m.readonly,
					type: m.kind === "method" ? m.returnType : m.type,
					...(m.kind === "property" && m.value !== undefined ? { value: m.value } : {}),
					origin: m.origin,
				})),
				extends: shape.extends,
				implements: shape.implements,
			};

			records.push({
				localKey: piece.localKey,
				parentLocalKey: piece.parentLocalKey,
				kindCode: piece.kindCode,
				name: piece.name,
				lineStart: piece.lineStart,
				lineEnd: piece.lineEnd,
				sizeMetric: piece.sizeMetric,
				formHash: piece.formHash,
				stream1Form: form,
				stream2Postings: euPostingsOfForm(form, config),
			});
		}

		return records;
	},
};
