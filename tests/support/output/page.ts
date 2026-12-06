"use strict";

// WHAT THE RUN STORED ABOUT A PAIR. The warm path renders from the sqlite index,
// so the row it reads is the one the test checks: the signals the engine stored,
// with every term a verdict needs. The page's own payload is never read here.

import { DatabaseSync } from "node:sqlite";

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The `signals` values of a tool's pairs table, read-only, in pair order. */
const pairSignalsOf = (file: string, table: string): unknown[] => {
	const db = new DatabaseSync(file, { readOnly: true });
	try {
		return db.prepare(`SELECT signals FROM ${table} ORDER BY a, b`).all().map((row) => JSON.parse(String(row.signals)));
	} finally {
		db.close();
	}
};

/** The keys of one stored pair row's `signals` JSON. */
const signalKeysOf = (value: unknown): string[] => {
	if (!isRecord(value)) throw new Error("the stored signals are not a JSON object");

	return Object.keys(value).sort();
};

/** The engine's terms the warm page must repeat, at the engine's own precision. */
/** A stored pair row's decision keys: the whole verdict, plus the kind it decided. */
const REQUIRED_SIGNAL_KEYS: readonly string[] = [
	"similarity",
	"categories",
	"mass",
	"n",
	"k",
	"validity",
	"volume",
	"confidence",
	"score",
	"threshold",
	"match",
	"kind",
];

export { pairSignalsOf, REQUIRED_SIGNAL_KEYS, signalKeysOf };
