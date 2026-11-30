"use strict";

// THE PAGE, ASSEMBLED FROM DISK ONE RECORD AT A TIME.
//
// `collectOverviewData` (./collect) is the same payload built from an ARRAY of
// matches: every finding, every pair, every diffed row alive at once. On the project
// that motivated this the page was 435 MB of JSON, and the objects behind it were what
// a 1024 MB heap could not hold — the findings alone were 265 MB of the file.
//
// Here the records come from a spool (match-spool.ts, written while the lint ran) and
// the payload's two big arrays are LAZY: `pairs` and `findings` are array-likes whose
// `at(i)` reads one record, hands it to the shell, and lets it die. The page therefore
// costs one record plus what cannot be streamed at all — the sort keys, the entity
// table every pair is explained against, and the group/folder trees, which are small
// summaries of ids only.
//
// THE BYTES ARE DESCRIBE COMP'S BYTES. Scored matches arrive in the order the rule
// scored them, so the first pass sorts by the same (tier, confidence) key the terminal
// report uses, and `findings` keeps the page's own order (confidence, highest first).
// The payload's shape, keys and values are unchanged: a reader cannot tell which of
// the two builders wrote the file.

import * as path from "node:path";
import * as pkg from "@md-code/entities-uniqueness/package.json";
import { DEFAULT_WEIGHTS, DEFAULT_THRESHOLDS } from "@md-code/entities-uniqueness/decision-maker";
import { pairFinding } from "@md-code/entities-uniqueness/report/errorTypes/index";
import { SIGNALS } from "@md-code/entities-uniqueness/report/errorTypes/vocabulary/labels";
import { createSpool } from "@md-code/entities-uniqueness/match-spool";
import { KIND, TIER } from "@md-code/entities-uniqueness/constants";
import { DIFFABLE, buildPair, countBy } from "./collect";
import { buildGroups } from "./groups";
import { buildFolders } from "./folders";

// The reading order of the terminal report — the same three verdicts describeComp
// puts first (report/errorTypes, `describeComp`).
const TIER_ORDER = { [TIER.Error]: 0, [TIER.Extract]: 1, [TIER.Warn]: 2 };

/**
 * An array JSON.stringify can walk without the array existing: `length` and `at(i)`.
 * The shell (html/shell, `jsonChunks`) recognises it by exactly those two members.
 */
const lazyList = (length, at) => ({ length, at });

type Ref = {
	// Where the match sits in the spool of scored matches.
	index: number;
	tierOrder: number;
	confidence: number;
	// What the group and folder trees need of the finding, and nothing else.
	row: {
		id: string;
		kind: string;
		confidence: number | null;
		tier: string | null;
		left: Record<string, unknown> | null;
		right: Record<string, unknown> | null;
		hasPair: boolean;
	};
	// Where the serialized finding landed, once it has been written.
	finding: number;
	pair: number | null;
};

/**
 * Build the page payload from a spool of scored matches.
 *
 * `spool` holds the matches in the order they were scored; `entities` is NOT passed —
 * the entity table every pair is explained against is rebuilt from the sides those
 * matches name, in the same first pass (that is why the spool is read twice: the pair
 * of file 9 000 may name an entity first seen at file 1).
 */
const collectStreamedData = ({
	spool,
	spoolDir,
	repoRoot,
	files = 0,
	entityCount = 0,
	config = {},
	catalogPath = null,
	notices = [],
	generatedAt,
}: any) => {
	const opts = {
		ignoredMembers: config.ignoredMembers ?? [],
		tuning: config.tuning ?? {},
	};

	// PASS ONE — the two sides of every match, and the sort keys.
	const candidates = new Map();
	const refs: Ref[] = [];
	for (const match of spool.read()) {
		for (const entity of [match.a, match.b]) {
			if (!entity) continue;
			const key = `${entity.sourceFile}#${entity.name}`;
			if (!candidates.has(key)) candidates.set(key, entity);
		}
		const tier = match.tier ?? match.decision?.tier ?? null;
		refs.push({
			index: refs.length,
			tierOrder: TIER_ORDER[tier] ?? 3,
			confidence: match.decision?.confidence ?? match.confidence ?? 0,
			row: { id: "", kind: "", confidence: null, tier: null, left: null, right: null, hasPair: false },
			finding: -1,
			pair: null,
		});
	}
	const entities = [...candidates.values()];

	// THE READING ORDER of the terminal report: verdicts first, then by confidence.
	// Stable, so the order a run scored equal matches in is the order they are shown.
	refs.sort((a, b) => a.tierOrder - b.tierOrder || b.confidence - a.confidence);

	// PASS TWO — one finding and at most one pair at a time. Both are serialized straight
	// into their own spool, so neither the finding (with its decision and its message)
	// nor the pair (with the two source spans and the analysis between them) is kept.
	const findingsSpool = createSpool(path.join(spoolDir, "findings.jsonl"));
	const pairsSpool = createSpool(path.join(spoolDir, "pairs.jsonl"));
	for (const ref of refs) {
		const match = spool.line(ref.index);
		if (!match) continue;
		const finding = pairFinding(match, opts);
		const pair = DIFFABLE.has(finding.kind) ? buildPair({ finding, repoRoot, candidates, opts, entities }) : null;
		const withPair = { ...finding, hasPair: pair !== null };
		ref.finding = findingsSpool.append(withPair);
		ref.row = {
			id: finding.id,
			kind: finding.kind,
			confidence: finding.confidence,
			tier: finding.tier,
			left: finding.left,
			right: finding.right,
			hasPair: pair !== null,
		};
		if (pair !== null) ref.pair = pairsSpool.append(pair);
	}

	// The page's own order: highest confidence first (report/user-user-report/data/collect,
	// `withPair.sort`). Stable, as the array sort it replaces.
	const byConfidence = [...refs].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
	const rows = byConfidence.map((ref) => ref.row);
	const pairOrder = refs.filter((ref) => ref.pair !== null);
	const groups = buildGroups(rows);
	const folders = buildFolders(rows);
	const folderCount = (node) => 1 + node.children.reduce((sum, child) => sum + folderCount(child), 0);
	const roots = new Set(refs.map((ref) => String(ref.row.left?.path ?? "").split("/")[0]).filter(Boolean));
	const weights = { ...DEFAULT_WEIGHTS, ...(config.weights ?? {}) };
	const thresholds = { ...DEFAULT_THRESHOLDS, ...(config.thresholds ?? {}) };

	return {
		meta: {
			tool: pkg.name,
			version: pkg.version,
			repoRoot,
			repoName: path.basename(repoRoot),
			generatedAt: generatedAt ?? new Date().toISOString(),
			catalogPath: catalogPath ? path.relative(repoRoot, catalogPath) : null,
			scanRoots: config.roots ?? [],
			weights,
			thresholds,
			filesScanned: files,
			entityCount,
			roots: [...roots],
			notices,
		},
		stats: {
			findings: rows.length,
			duplicates: rows.filter((row) => row.kind === KIND.Duplicate).length,
			extract: rows.filter((row) => row.kind === KIND.Extract).length,
			similar: rows.filter((row) => row.kind === KIND.Similar).length,
			clusters: rows.filter((row) => row.kind === KIND.Cluster).length,
			aliases: rows.filter((row) => row.kind === KIND.Alias).length,
			dropped: rows.filter((row) => row.kind === KIND.Dropped).length,
			pairs: pairOrder.length,
			groups: groups.length,
			folders: folderCount(folders),
		},
		byKind: countBy(rows, "kind"),
		signals: SIGNALS.map((s) => ({ key: s.key, label: s.label, short: s.short, color: s.color, what: s.what })),
		// ONE RECORD AT A TIME: the shell writes each of these to disk as it is read.
		findings: lazyList(byConfidence.length, (i) => findingsSpool.line(byConfidence[i].finding)),
		pairs: lazyList(pairOrder.length, (i) => pairsSpool.line(pairOrder[i].pair as number)),
		groups,
		folders,
		decisions: { weights, thresholds },
	};
};

export { collectStreamedData, lazyList };
