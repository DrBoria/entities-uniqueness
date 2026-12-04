"use strict";

// THE RULE: index rows → diagnostics. `ensure` says whether the index is usable,
// `findingsFor`/`findingsLive` say what it says about this file, `context.report`
// says it. No corpus walk, no parsing, no table name lives here. The options,
// their defaults and the schema built from them live in `config/defaults`.

import * as path from "node:path";

import { canonicalRoot, relPosix } from "@md-code/utils/fs";
import { isCliEntry } from "@md-code/utils/process";
import { DEFAULTS, SCHEMA, withDefaults } from "@md-code/entities-uniqueness/config/defaults";
import { CODE, ESLINT_SCRIPT, STATE, PLUGIN, TOOL } from "@md-code/entities-uniqueness/constants";
import { ensure, findingsFor, findingsLive } from "@md-code/entities-uniqueness/index/workflow";
import { indexBuildFailed, indexBuilding, indexMisconfigured } from "@md-code/entities-uniqueness/report/notices";

const meta = {
	type: "problem",
	docs: { description: "one entity, one place: duplicate and near-duplicate entities across the workspace" },
	// ESLint validates `context.options[i]` against `schema[i]`: one option object.
	schema: [SCHEMA],
	// Placeholders only: the sentence bodies live in `report/notices.ts` (the
	// index texts) and `findings.ts` (the entity texts), so a message is never
	// written twice.
	messages: {
		[CODE.Duplicate]: "{{reason}}",
		[CODE.Partial]: "{{reason}}",
		[CODE.Alias]: "{{reason}}",
		[CODE.Inclusion]: "{{reason}}",
		indexBuilding: "{{progress}}",
		indexFailed: "{{reason}}",
	},
	defaultOptions: [DEFAULTS],
};

const isUnder = (root, file) => file === root || file.startsWith(`${root}${path.sep}`);

// The one sentence a file-level diagnostic carries while the index is not usable,
// as the code it carries with it: `indexBuilding` while a worker is filling the
// index, `indexFailed` when it will not be filled at all.
const unreadyMessage = (outcome) => {
	if (outcome.state === STATE.Building) return { messageId: "indexBuilding", data: { progress: indexBuilding(outcome.progress) } };
	if (outcome.state === STATE.Failed)
		return {
			messageId: "indexFailed",
			data: { reason: outcome.message ? indexBuildFailed(outcome.message) : indexMisconfigured("the build left no reason", TOOL) },
		};

	return { messageId: "indexFailed", data: { reason: indexMisconfigured("the index is not ready", TOOL) } };
};

const reportAll = (context, findings) => {
	for (const finding of findings)
		context.report({
			loc: { start: { line: finding.line, column: finding.column }, end: { line: finding.endLine, column: finding.endColumn } },
			messageId: finding.messageId,
			data: finding.data,
		});
};

const create = (context) => {
	const options = withDefaults(context.options[0]);
	const root = canonicalRoot(String(context.cwd ?? process.cwd()));
	const filename = canonicalRoot(String(context.filename ?? context.getFilename()));
	if (!isUnder(root, filename)) return {};
	const rel = relPosix(root, filename);
	const outcome = ensure({ ...options, root });
	if (outcome.state !== STATE.Ready) {
		const unready = unreadyMessage(outcome);
		return {
			"Program:exit"(node) {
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
				: findingsLive({ ...options, root }, db, rel, context.sourceCode?.text ?? context.getSourceCode().text);
			reportAll(context, findings);
		},
	};
};

const rule = { meta, create };
// The rule id comes from the one place the tool names itself: `md-code-entities/...`.
const rules = { [TOOL]: rule };
const plugin = { meta: { name: PLUGIN }, rules };

export { plugin, rule, rules };
