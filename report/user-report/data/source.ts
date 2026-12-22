"use strict";

// Reading the two sides of a diff: the lines come from the source on disk at
// the line numbers the records reported, so the viewer shows the code AS THE
// FILE HAS IT. The paths are relative to the run's root directory.

import * as path from "node:path";

import { readSource } from "@md-code/utils/fs";

/** The line range one place occupies: the report anchors and slices from it. */
export interface SpanLines {
	readonly startLine: number;
	readonly endLine: number;
	readonly lines: readonly string[];
}

/** Where `sourceFile` lives under `root`. */
const resolveUnder = (root: string, sourceFile: string): string | null => {
	if (!sourceFile) return null;
	const abs = path.isAbsolute(sourceFile) ? sourceFile : path.resolve(root, sourceFile);
	const relative = path.relative(root, abs);

	return relative === "" || (relative !== ".." && !relative.startsWith("../")) ? abs : null;
};

/** The lines one place occupies, read from disk — `null` when the file is gone
 * or the range does not fit it. */
const spanLinesOf = (root: string, sourceFile: string, line: number, endLine: number): SpanLines | null => {
	const abs = resolveUnder(root, sourceFile);
	if (abs === null) return null;
	const source = readSource(abs);
	if (source === null) return null;
	const all = source.text.split(/\r?\n/);
	if (all.length === 0) return null;
	const startLine = Math.max(1, Math.min(all.length, line || 1));
	const lastLine = Math.max(startLine, Math.min(all.length, endLine || startLine));

	return { startLine, endLine: lastLine, lines: all.slice(startLine - 1, lastLine) };
};

export { resolveUnder, spanLinesOf };
