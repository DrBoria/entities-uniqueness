"use strict";

// Everything the run could NOT read, parse or write. A notice is not a finding
// — a finding is a demand on the code, a notice is a caveat about the analysis
// that produced the findings ("this file was skipped, so the answer is
// partial"). It is collected here and printed by the report, exactly once, at
// the end of the run.

import { render } from "./errorTypes/codes";
import { CODE } from "@md-code/entities-uniqueness/constants";

// ── The words the rule says ─────────────────────────────────────────────────
// A user never reads a sentence that was typed in the rule, the workflow or the
// worker: those call these builders, and the body of the sentence lives here,
// next to the notices. cu and uu copy this module, so nothing here bakes in a
// package name — the tool's own name and the index file's name are arguments.

/** The wait: a build is running, and the file is not checked yet. */
const indexBuilding = (progress?: { done?: number; total?: number } | null): string =>
	progress && Number(progress.total) > 0
		? `index is being built — ${progress.done} of ${progress.total}`
		: "index is being built";

/** The build died, with its own last words when it left any. */
const indexBuildFailed = (reason?: string | null): string =>
	`index build failed — ${reason || "unknown error"}; this file is not checked until it is built`;

/** The index cannot be used at all — not a build result, a broken store. */
const indexMisconfigured = (problem: string, tool: string): string =>
	`${tool}: the index is not usable — ${problem}; this file is not checked until it is rebuilt`;

/** The build's progress line: what is in scope and how much of it is new. */
const indexScope = (files: number, toParse: number): string => `index: ${files} file(s) in scope, ${toParse} to parse`;

/** The build's summary line, under the one prefix its stderr lines carry. */
const indexSummary = (summary: string): string => `index: ${summary}`;

const NOTICES = [];

const severity = (text) => String(text ?? "").trim();

const notice = (text) => {
	const line = severity(text);
	if (!line) return line;
	NOTICES.push(line);
	return line;
};

// `noticed(fn, message)` — run `fn`, and if it throws, record the message with
// the error's own words appended. Returns `null` on failure so callers keep a
// plain value instead of an exception they would have to swallow silently.
const noticed = (fn, message) => {
	try {
		return fn();
	} catch (err) {
		notice(render(CODE.NoticeDetail, { message, reason: err && err.message ? err.message : String(err) }));
		return null;
	}
};

const takeNotices = () => NOTICES.splice(0, NOTICES.length);

const peekNotices = () => [...NOTICES];

const resetNotices = () => {
	NOTICES.length = 0;
};

export {
	indexBuildFailed,
	indexBuilding,
	indexMisconfigured,
	indexScope,
	indexSummary,
	notice,
	noticed,
	peekNotices,
	resetNotices,
	takeNotices,
};
