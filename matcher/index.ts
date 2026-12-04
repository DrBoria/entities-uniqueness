"use strict";

// MATCHER: the five signals, aggregated into one answer.
//
// This is the only entry point the decision-maker uses. `matchSignals` computes
// every signal for a pair and blends them into one confidence; `hasEvidence`
// says whether ANY signal had something to say. `name` rides in the evidence
// (a name is part of a signature) but never gates: entities with no shape at
// all still get the name they were compared by.

import { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { IDENTITY_SIGNALS, SIGNAL } from "@md-code/entities-uniqueness/constants";
import { score as inheritanceScore } from "./inheritance";
import { score as methodsScore, shapeScore } from "./methods";
import { nameScore, score as signatureScore } from "./signature";
import { score as valuesScore } from "./values";

const round = (n: number): number => Math.round(n * 1000) / 1000;

const present = (signal): boolean => Boolean(signal) && signal.hasEvidence !== false;

const signalsOf = (a, b, opts?) => ({
	[SIGNAL.Properties]: shapeScore(a, b, opts),
	[SIGNAL.Methods]: methodsScore(a, b, opts),
	[SIGNAL.Signature]: signatureScore(a, b, opts),
	[SIGNAL.Values]: valuesScore(a, b, opts),
	[SIGNAL.Inheritance]: inheritanceScore(a, b, opts),
	[SIGNAL.Name]: nameScore(a, b, opts),
});

/**
 * Blend one pair's signals into a confidence.
 *
 * The identity signals SHARE an identity budget: a pair is judged on the
 * evidence it has, so each signal that fired is re-normalised over the ones
 * that fired and the whole budget is spent on them — a shape with properties
 * and no methods is not punished for having no methods. A signal that fired
 * with no evidence at all (`hasEvidence === false`) is left out entirely.
 *
 * `name` is added on top of the budget, never instead of it: two identical
 * shapes called differently are still duplicates (duplication does not care
 * about the label), and two different shapes with a similar name are not.
 */
const combine = (signals, rawWeights?) => {
	const weights = { ...DEFAULTS.weights, ...(rawWeights || {}) };
	const evidencing = IDENTITY_SIGNALS.filter((key) => present(signals[key]));
	const budget = IDENTITY_SIGNALS.reduce((sum, key) => sum + (weights[key] ?? 0), 0);
	const fired = evidencing.reduce((sum, key) => sum + (weights[key] ?? 0), 0);
	const contributions: Record<string, number> = {};
	let score = 0;
	for (const key of evidencing) {
		if (fired === 0) break;
		const share = (weights[key] ?? 0) / fired;
		contributions[key] = signals[key].score * share * budget;
		score += contributions[key];
	}
	const name = present(signals[SIGNAL.Name]) ? signals[SIGNAL.Name].score : 0;
	contributions[SIGNAL.Name] = name * (weights[SIGNAL.Name] ?? 0);
	score += contributions[SIGNAL.Name];
	return { score: round(score), contributions, evidencing };
};

/** Every signal for one pair, blended. Called only by the decision-maker. */
const matchSignals = (a, b, opts?) => {
	const o = opts ?? {};
	const evidence = signalsOf(a, b, o);
	const blended = combine(evidence, o.weights);
	const hasEvidence = Object.keys(evidence).some((key) => present(evidence[key]));
	return { score: blended.score, hasEvidence, evidence };
};

export { combine, matchSignals };
