"use strict";

// packages/entities-uniqueness/matcher/run.ts — EU match worker entry point.

import type { Observation } from "@md-code/utils/evidence/scoring";
import type { EuRecordForm } from "../normalize/tap";
import { matchInheritance } from "./inheritance";
import { matchMethods } from "./methods";
import { matchSignature } from "./signature";
import { matchValues } from "./values";

export interface MatchPairInput {
	readonly recordA: number;
	readonly recordB: number;
	/** The Stream 1 form of record A, already decoded by the caller (`stream.readBlob`). */
	readonly formA: EuRecordForm;
	/** The Stream 1 form of record B, already decoded by the caller (`stream.readBlob`). */
	readonly formB: EuRecordForm;
}

/** One pair's result: the two ids and the observations the categories carried out. */
export interface MatchPairResult {
	readonly recordA: number;
	readonly recordB: number;
	readonly observations: readonly Observation[];
}

/** The EU match worker entry: run all categories over each pair, merge the observations. */
const runEuMatcher = (chunks: readonly MatchPairInput[]): readonly MatchPairResult[] => {
	const out: MatchPairResult[] = [];

	for (const chunk of chunks) {
		const observations: Observation[] = [
			...matchInheritance([chunk.formA], [chunk.formB]),
			...matchMethods([chunk.formA], [chunk.formB]),
			...matchSignature([chunk.formA], [chunk.formB]),
			...matchValues([chunk.formA], [chunk.formB]),
		];

		out.push({ recordA: chunk.recordA, recordB: chunk.recordB, observations });
	}

	return out;
};

export { runEuMatcher };
