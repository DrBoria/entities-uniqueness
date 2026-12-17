"use strict";

// THE WORKFLOW — the product's pipeline: normalized data → filter → match →
// decision-maker → report. The workflow moved here from `rules/index.ts`
// byte for byte.

import type { RuleReport } from "@md-code/eslint-plugin/report/cli";

import type { DEFAULTS } from "@md-code/entities-uniqueness/config/defaults";
import { PAIR_LIMITS, scoringOf } from "@md-code/entities-uniqueness/config/defaults";
import { normalizeFolders } from "@md-code/entities-uniqueness/config/paths";
import { decisionsOf } from "@md-code/entities-uniqueness/decision-maker";
import { filterOf } from "@md-code/entities-uniqueness/filter/index";
import { createHeritageContext } from "@md-code/entities-uniqueness/matcher/inheritance";
import { matchPairs } from "@md-code/entities-uniqueness/matcher/index";
import type { IndexedScope, StoredEntity } from "@md-code/eslint-plugin/index/worker";
import { readEntities } from "@md-code/eslint-plugin/index/worker";
import { RULE_ID } from "@md-code/entities-uniqueness/constants";
import type { NormalizedEntity, NormalizedFileData } from "@md-code/entities-uniqueness/normalizer/types";
import { reportOf } from "@md-code/entities-uniqueness/report/index";

/** One stored row's form is eu's own entity: the normalizer answered it and the
 * worker stored it untouched. The normalizer's own path-free identity (a bare
 * name) is re-keyed here, under the row's root-relative file the worker writes
 * beside it — the identity the filter, the report and the message name it by —
 * while the declaration identities the checker resolved stay exactly as the pass
 * answered them. `null` when the row carries a shape this build cannot read as
 * an entity. */
const entityOf = (path: string, row: StoredEntity): NormalizedEntity | null => {
	const form = row.form;
	if (typeof form !== "object" || form === null) return null;
	const record = form as Record<string, unknown>;
	if (typeof record.name !== "string" || typeof record.kind !== "string") return null;

	const entity = form as NormalizedEntity;

	return { ...entity, sourceFile: path, path, id: `${path}#${entity.name}` };
};

/**
 * The workflow: normalized data → filter → match → decision-maker → report.
 * The filter answers every rejection BEFORE a pair is matched; the matchers
 * only say what was compared; the decision-maker turns the engine's answer
 * into a verdict; the report groups, folds and writes the page.
 *
 * The entities are read through `readEntities` — every file's rows as the pass
 * carries them, this run's answer or an earlier run's. Nothing here opens a
 * program: the worker owns it, and the normalizer answered its entity as a pure
 * function of the file.
 */
export const workflow = (indexed: IndexedScope, config: typeof DEFAULTS): RuleReport => {
	// The product's normalized data, read back through the stored entity rows.
	const files: NormalizedFileData[] = [];
	for (const [path, rows] of readEntities(indexed, RULE_ID)) {
		const entities = rows.map((row) => entityOf(path, row)).filter((entity): entity is NormalizedEntity => entity !== null);
		files.push({ path, entities });
	}

	// ONE FOLDER FORM: the same normalised list `files()` indexed is the one
	// the filter compares a root-relative entity path against.
	const canonFolders = normalizeFolders(config.entitiesFolder, indexed.root);

	// ── THE FILTER: the whole rejection step, before any matcher ──
	const { kept, dropped } = filterOf(files, {
		ignoredMembers: config.ignoredMembers,
		knownDuplicates: config.knownDuplicates,
		canonFolders,
		limits: PAIR_LIMITS,
	});

	// ── THE MATCH: the five groups as one observation list per kept pair ──
	const matched = matchPairs(kept, {
		heritage: createHeritageContext(files.flatMap((file) => file.entities)),
		ignoredMembers: config.ignoredMembers,
		scoring: scoringOf(config),
	});

	// ── THE DECISION-MAKER: one verdict per pair, the engine's cut applied ──
	const matches = decisionsOf(matched, {
		scoring: scoringOf(config),
		ignoredMembers: config.ignoredMembers,
	});

	// ── THE REPORT: groups, lanes, the page, and the ESLint messages ──
	return reportOf({ root: indexed.root, config, files, matches, dropped });
};
