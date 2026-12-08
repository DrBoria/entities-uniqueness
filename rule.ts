"use strict";

// THE RULE: index rows → diagnostics. The shared shell (`@md-code/eslint-plugin`)
// owns everything an index-backed rule does alike — the failure handler, the
// lint root, the CLI-or-editor branch, the notices of an index that is not
// ready; this file only hands it what is this rule's own. No corpus walk, no
// parsing, no table name lives here. The options, their defaults and the schema
// built from them live in `config/defaults`; they are RESOLVED ONCE here, and
// the worker gets that same object.

import type { DatabaseSync } from "node:sqlite";

import { createRule } from "@md-code/eslint-plugin/rule";

import { OPTIONS, SCHEMA } from "@md-code/entities-uniqueness/config/defaults";
import { CODE, PLUGIN, STATE, TOOL } from "@md-code/entities-uniqueness/constants";
import { ensure, findingsFor, findingsLive, resolveOptions } from "@md-code/entities-uniqueness/index/workflow";

const rule = createRule({
	tool: TOOL,
	description: "one entity, one place: duplicate and near-duplicate entities across the workspace",
	schema: [SCHEMA],
	defaultOptions: [OPTIONS],
	// Placeholders only: the sentence bodies live in `report/notices.ts` (the
	// index texts) and `report/findings.ts` (the entity texts).
	messages: {
		[CODE.Duplicate]: "{{reason}}",
		[CODE.DuplicatedPart]: "{{reason}}",
		[CODE.GroupOfDuplicates]: "{{reason}}",
		[CODE.Partial]: "{{reason}}",
		[CODE.Alias]: "{{reason}}",
		[CODE.Inclusion]: "{{reason}}",
	},
	states: { ready: STATE.Ready, building: STATE.Building, failed: STATE.Failed },
	resolve: (raw, root) => resolveOptions({ ...(typeof raw === "object" && raw !== null ? raw : {}), root }),
	// The CLI reads the rows the build wrote; an editor runs the same loop live.
	ensure,
	// The shell's `ensure` answers with its own `Outcome`, whose `db` it types as
	// `unknown`: it is the index handle `ensure` opened, so the cast says so again.
	findingsFor: (_options, db, rel) => findingsFor(db as DatabaseSync, rel),
	findingsLive: (options, db, rel, text) => findingsLive(options, db as DatabaseSync, rel, text),
});

const rules = { [TOOL]: rule };
const plugin = { meta: { name: PLUGIN }, rules };

export { plugin, rule, rules };
