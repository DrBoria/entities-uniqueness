"use strict";

// THE RULE DECLARATION — how this product plugs into the shared controller.
//
// The controller (`@md-code/eslint-plugin/rule`) owns the run: ESLint's file
// list, the scope, the index, the normalizer call, and the save. This file
// owns WHAT the run is — the product's identity, its option surface, the
// hooks (`files` / `normalizer`) no batch has cut into the plugin yet — and
// hands them to `createSharedRule`. The workflow lives in `rules/workflow.ts`.
//
// The workflow is the one order THE LAW states: normalize → filter (ALL
// rejection happens here) → match → decision-maker → report.

import { createSharedRule } from "@md-code/eslint-plugin/rule";
import type { Uncut } from "@md-code/eslint-plugin/rule";
import type { ProductRulePlugin } from "@md-code/eslint-plugin/rule/types";
import { configSchema } from "@md-code/eslint-plugin/config";
import type { RuleReport } from "@md-code/eslint-plugin/report/cli";
import { canonFiles } from "@md-code/eslint-plugin/index/worker";

import { DEFAULTS, OPTIONS, treeLimitsOf } from "@md-code/entities-uniqueness/config/defaults";
import { normalizeFolders } from "@md-code/entities-uniqueness/config/paths";
import { NORMALIZER_ID, NORMALIZER_VERSION, PLUGIN, RULE_ID, TOOL } from "@md-code/entities-uniqueness/constants";
import { normalizeWith } from "@md-code/entities-uniqueness/normalizer/extract";
import { workflow } from "./workflow";

/** What the product declares to the shared rule: the schema ESLint validates and
 * the pure normalizer of §5.4 — its id and version from the product's own
 * `constants`, its pass a function of `(SourceFile, TypeChecker)` whose limits
 * come from this file's `DEFAULTS`, never from a third argument. */
const descriptor: ProductRulePlugin = {
	config: { schema: configSchema(DEFAULTS, OPTIONS) },
	normalizers: [{ id: NORMALIZER_ID, version: NORMALIZER_VERSION, normalize: normalizeWith(treeLimitsOf(DEFAULTS)) }],
};

/** What ESLint reads from the rule: its id, its sentence, its message texts. */
const META = {
	id: RULE_ID,
	description: "Entities-uniqueness: an entity that duplicates another — object literals, classes, interfaces, enums.",
	messages: {
		duplicate: "{{reason}}",
		duplicatedPart: "{{reason}}",
		groupOfDuplicates: "{{reason}}",
	},
};

/** The hooks of the product no batch has cut into the plugin yet. */
const uncut: Uncut<typeof DEFAULTS, RuleReport> = {
	defaults: DEFAULTS,

	/**
	 * The files the rule indexes besides the ones ESLint lints under the root:
	 * the configured entity folders, each listed through ESLint's own answer
	 * anchored on the folder. The controller's pass stats each one and keeps its
	 * normalized data on the same terms as a linted file.
	 */
	files: ({ root, config }): readonly string[] => {
		const folders = normalizeFolders(config.entitiesFolder, root);
		const files: string[] = [];
		for (const folder of folders) files.push(...canonFiles({ root, folder, ruleId: RULE_ID }));

		return files;
	},

	workflow,
};

/** The one rule of this product. */
const rule = createSharedRule(descriptor, META, uncut);

/** The rule map: the shape an ESLint plugin exports. */
const rules = { [TOOL]: rule };

/** The ESLint plugin object: what a config spreads into `plugins`. */
const plugin = { rules };

export { PLUGIN, plugin, rule, rules };
