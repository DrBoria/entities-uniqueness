"use strict";

// THE EVIDENCE RUBRIC: what one agreement is WORTH, in the engine's own shapes.
//
// Kept beside the rule options but not inside them, so the categories, their
// weights and the confidence numbers can be read (and overridden) without
// parsing the option schema. The engine
// (`@md-code/utils/evidence/scoring`) reads `{ categories, confidence,
// threshold }`; this file is that object as DATA.

import type { CategoryConf, ConfidenceConf, ScoringConfig } from "@md-code/utils/evidence/scoring";

import { CATEGORY, RULE } from "@md-code/entities-uniqueness/constants";

/** One rule: how much one instance counts as agreement and as evidence volume. */
const rule = (scoreWeight: number, evidenceWeight: number = scoreWeight) =>
	Object.freeze({ scoreWeight, evidenceWeight });

// ── The five categories, rule by rule ───────────────────────────────────────
// The listed model gives properties 0.25, methods 0.25, signature 0.20, values
// 0.15, inheritance 0.05 — 0.90 in total, and at 0.25 a pair whose properties
// agree perfectly could never reach the 0.5 cut (its ceiling would be 0.45 ×
// confidence). The data shape is the evidence an entity copy leaves behind, so
// `properties` carries the weight that makes a renamed shape a finding; the
// other four keep the model's relative order and sum with it to 1.
const CATEGORIES: Record<string, CategoryConf> = Object.freeze({
	[CATEGORY.Properties]: Object.freeze({
		weight: 0.6,
		rules: Object.freeze({
			[RULE.PropertyName]: rule(1.5),
			[RULE.PropertyType]: rule(4),
		}),
	}),
	[CATEGORY.Methods]: Object.freeze({
		weight: 0.15,
		rules: Object.freeze({
			[RULE.MethodName]: rule(2),
			[RULE.ParamType]: rule(4),
			[RULE.ParamCount]: rule(2),
			[RULE.ReturnType]: rule(3),
		}),
	}),
	[CATEGORY.Signature]: Object.freeze({
		weight: 0.15,
		rules: Object.freeze({
			[RULE.NameSpelling]: rule(2),
			[RULE.NameToken]: rule(2),
		}),
	}),
	[CATEGORY.Values]: Object.freeze({
		weight: 0.05,
		rules: Object.freeze({
			[RULE.SetMember]: rule(4),
			[RULE.Leaf]: rule(5),
		}),
	}),
	[CATEGORY.Inheritance]: Object.freeze({
		weight: 0.05,
		rules: Object.freeze({
			[RULE.Base]: rule(4, 5),
			[RULE.Alias]: rule(5, 5),
		}),
	}),
});

// How agreement turns into confidence: validity and volume, both stated here.
const CONFIDENCE: ConfidenceConf = Object.freeze({ alpha: 1, beta: 1, m: 5, penaltyExponent: 1, decay: 0.5 });

// The one cut (`score = similarity × confidence`). Calibration is a later task.
const THRESHOLD = 0.5;

// A renamed method counts as the same method above this spelling similarity
// (`getUser` ~ `fetcUser` 0.875 is a rename; `fetchUser` ~ `getUser` 0.667 is
// not). The pairing and the graded name observation both read it.
const NEAR_MISS_FLOOR = 0.8;

/** The engine's own config: what `decide()` reads. */
const RUBRIC: ScoringConfig = Object.freeze({ categories: CATEGORIES, confidence: CONFIDENCE, threshold: THRESHOLD });

// The report layer still asks for one number per category and for the two
// threshold words; both are derived here from the single config above.
const DEFAULT_WEIGHTS: Readonly<Record<string, number>> = Object.freeze(
	Object.fromEntries(Object.entries(CATEGORIES).map(([id, category]) => [id, category.weight])),
);
const DEFAULT_THRESHOLDS: Readonly<{ error: number; warn: number }> = Object.freeze({ error: THRESHOLD, warn: THRESHOLD });

export { CATEGORIES, CONFIDENCE, DEFAULT_THRESHOLDS, DEFAULT_WEIGHTS, NEAR_MISS_FLOOR, RUBRIC, THRESHOLD };
