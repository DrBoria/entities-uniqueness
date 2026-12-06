"use strict";

// THE RULE: index rows → diagnostics. `ensure` says whether the index is usable,
// `findingsFor` / `findingsLive` say what it says about this file,
// `context.report` says it. No corpus walk, no parsing, no table name lives
// here. The options, their defaults and the schema built from them live in
// `config/defaults`; they are RESOLVED ONCE, here, and the worker gets that same
// object.

import { installFailureHandler } from "@md-code/utils/errors";
import { canonicalRoot, relativePathOf } from "@md-code/utils/fs";
import { isCliEntry } from "@md-code/utils/process";

import { OPTIONS, SCHEMA } from "@md-code/entities-uniqueness/config/defaults";
import { CODE, ESLINT_SCRIPT, PLUGIN, STATE, TOOL } from "@md-code/entities-uniqueness/constants";
import { ensure, findingsFor, findingsLive, resolveOptions } from "@md-code/entities-uniqueness/index/workflow";
import { indexBuildFailed, indexBuilding, indexMisconfigured } from "@md-code/entities-uniqueness/report/notices";

// The one global failure handler of this workspace is installed as soon as the
// plugin loads: anything that escapes the rule ends in one announced line.
installFailureHandler();

const meta = {
	type: "problem",
	docs: { description: "one entity, one place: duplicate and near-duplicate entities across the workspace" },
	// ESLint validates `context.options[i]` against `schema[i]`: one option object.
	schema: [SCHEMA],
	// Placeholders only: the sentence bodies live in `report/notices.ts` (the
	// index texts) and `report/findings.ts` (the entity texts).
	messages: {
		[CODE.Duplicate]: "{{reason}}",
		[CODE.DuplicatedPart]: "{{reason}}",
		[CODE.GroupOfDuplicates]: "{{reason}}",
		[CODE.Partial]: "{{reason}}",
		[CODE.Alias]: "{{reason}}",
		[CODE.Inclusion]: "{{reason}}",
		indexBuilding: "{{progress}}",
		indexFailed: "{{reason}}",
	},
	defaultOptions: [OPTIONS],
};

/** The file-level message a run that is not ready carries. */
const unreadyMessage = (outcome: { state: string; message?: string; progress?: { done?: number; total?: number } | null }) => {
	if (outcome.state === STATE.Building) return { messageId: "indexBuilding", data: { progress: indexBuilding(outcome.progress) } };
	if (outcome.state === STATE.Failed)
		return {
			messageId: "indexFailed",
			data: { reason: outcome.message ? indexBuildFailed(outcome.message) : indexMisconfigured("the build left no reason", TOOL) },
		};

	return { messageId: "indexFailed", data: { reason: indexMisconfigured("the index is not ready", TOOL) } };
};

/** A finding of this file, as `descriptorOf` shaped it. */
type FileFinding = { line: number; column: number; endLine: number; endColumn: number; messageId: string; data: unknown };

const reportAll = (context: { report: (descriptor: unknown) => void }, findings: readonly FileFinding[]): void => {
	for (const finding of findings)
		context.report({
			loc: { start: { line: finding.line, column: finding.column }, end: { line: finding.endLine, column: finding.endColumn } },
			messageId: finding.messageId,
			data: finding.data,
		});
};

const create = (context: {
	options: readonly unknown[];
	cwd?: string;
	filename?: string;
	getFilename: () => string;
	sourceCode?: { text: string };
	getSourceCode?: () => { text: string };
	report: (descriptor: unknown) => void;
}) => {
	const root = canonicalRoot(String(context.cwd ?? process.cwd()));
	// THE ONE RESOLUTION: defaults merged, the engine config validated. The worker
	// receives this object as it is and never merges it again.
	const raw = context.options[0];
	const options = resolveOptions({ ...(typeof raw === "object" && raw !== null ? raw : {}), root });
	const filename = canonicalRoot(String(context.filename ?? context.getFilename()));
	// A file OUTSIDE the lint root is processed like one inside it: its path has the
	// same root-relative POSIX spelling, and its findings print in that file.
	const rel = relativePathOf(root, filename);
	const outcome = ensure(options);
	if (outcome.state !== STATE.Ready) {
		const unready = unreadyMessage(outcome);
		return {
			"Program:exit"(node: { loc?: { start?: { line?: number } } } | undefined) {
				const line = node?.loc?.start?.line ?? 1;
				context.report({ loc: { start: { line, column: 0 }, end: { line, column: 0 } }, messageId: unready.messageId, data: unready.data });
			},
		};
	}
	if (!outcome.db) return {};
	const db = outcome.db;

	return {
		"Program:exit"() {
			// The CLI reads the rows the build wrote; an editor runs the same loop live.
			const findings = isCliEntry(process.argv[1], ESLINT_SCRIPT)
				? findingsFor(db, rel)
				: findingsLive(options, db, rel, context.sourceCode?.text ?? context.getSourceCode?.().text ?? "");
			reportAll(context, findings);
		},
	};
};

const rule = { meta, create };
const rules = { [TOOL]: rule };
const plugin = { meta: { name: PLUGIN }, rules };

export { plugin, rule, rules };
