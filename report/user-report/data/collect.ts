"use strict";

// Assemble the ONE JSON payload the overview renders.
//
// The MODEL states details only: the two source spans (read from disk),
// the SEMANTIC member links (which name matches which, per signal), the per-signal
// scores, the decision and the CLI block. It computes NO diff, NO character range,
// NO mark — code-diff does all of that in the browser from these details. The HTML
// file is self-contained: openable from disk, no server, no network, no sidecar.
//
// A declaration's lines are read from the disk the source is on: the stored form
// carries WHAT an entity is, WHERE it is stays in the source — one truth, one
// reading.

import * as path from "node:path";
import * as pkg from "@md-code/entities-uniqueness/package.json";
import { DEFAULT_THRESHOLDS, DEFAULT_WEIGHTS } from "@md-code/entities-uniqueness/decision-maker";
import { CATEGORIES, CONFIDENCE, DEFAULTS, THRESHOLD } from "@md-code/entities-uniqueness/config/defaults";
import { rowsOf } from "@md-code/entities-uniqueness/report/errorTypes/index";
import { CATEGORY_LABEL, SIGNALS, ruleLabel } from "@md-code/entities-uniqueness/report/errorTypes/vocabulary/labels";
import { buildGroups } from "./groups";
import { buildFolders } from "./folders";
import { planGroup } from "./group-plan";
import { NAV } from "./tabs";
import { spanLinesOf } from "./source";
import { pairKeyOf } from "@md-code/entities-uniqueness/report/links/table";
import { groupConnectionsOf, groupMessageOf } from "@md-code/entities-uniqueness/report/group-message";
import { PAGE_KIND, TIER, pageKindOf } from "@md-code/entities-uniqueness/constants";

// A page row is a pair the reader can open side by side: a copy and a fragment of
// a bigger shape. Everything else the engine measures (a weak similarity, an
// alias, a filtered pair) is console evidence, not a page row.
const DIFFABLE = new Set([PAGE_KIND.Duplicate, PAGE_KIND.Partial]);

// The tier the page prints: the ESLint severity the same row carries.
const tierOf = (row) => (row.tier === TIER.Error ? "error" : "warning");

// EVERY path the page prints is POSIX and relative to the scanned root — the same
// spelling the Findings table uses.
const relPath = (repoRoot, item): string => {
	if (!item) return item;
	const rel = path.isAbsolute(item) ? path.relative(repoRoot, item) : item;

	return rel.split(path.sep).join("/");
};

// A group member is an entity ID — `path#name` — so only the path part is relative.
const relMember = (repoRoot, member: string): string => {
	const at = member.lastIndexOf("#");
	if (at < 0) return relPath(repoRoot, member);

	return `${relPath(repoRoot, member.slice(0, at))}${member.slice(at)}`;
};

// The title of a stored group of duplicates: the shared entity name and how many
// entities carry it — `WorkspaceConfiguration (4 members)`.
const groupLabel = (members: readonly string[]): string => {
	const first = members[0] ?? "";
	const name = first.slice(first.lastIndexOf("#") + 1) || "—";

	return `${name} (${members.length} members)`;
};

/** The lines one side occupies, read from the disk the source is on. */
const spanForPlace = (root, candidates, item) => {
	if (!item || !item.path) return null;
	const entity = candidates.get(`${item.path}#${item.name ?? ""}`);
	const line = item.line ?? entity?.line ?? 1;
	const endLine = item.endLine ?? entity?.endLine ?? line;
	const span = spanLinesOf(root, String(item.path ?? entity?.sourceFile ?? ""), line, endLine);
	if (!span) return null;

	return {
		name: item.name ?? null,
		path: item.path,
		line,
		startLine: span.startLine,
		endLine: span.endLine,
		lines: [...span.lines],
		missing: false,
	};
};

/** The string list a row carries under one evidence key. */
const stringsOf = (value: unknown): readonly string[] =>
	Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const buildPair = ({ row, candidates, pairLanes, root }) => {
	const left = spanForPlace(root, candidates, row.left);
	const right = spanForPlace(root, candidates, row.right);
	if (!left || !right) return null;

	// THE LINKS ARE READ, NEVER RE-RESOLVED: the report phase already called
	// `linksBySignal` for this pair, and the page draws that answer.
	const lanes = pairLanes?.get(pairKeyOf(row.left, row.right));
	if (!lanes) return null;
	// THE PAGE'S «CLI OUTPUT» IS THE RULE'S MESSAGE, BYTE FOR BYTE.
	const cli = String(row.message ?? "");

	return {
		rowId: row.id,
		kind: row.kind,
		columns: [{ path: row.left.path }, { path: row.right?.path }],
		left,
		right,
		// SEMANTIC links per signal: code-diff resolves them into drawn lanes.
		links: lanes.links,
		// The scores behind each tab's legend (no ranges, no rows).
		analysis: lanes.analysis,
		// The shared imported types the pair was compared WITHOUT.
		excluded: stringsOf(row.evidence?.excluded),
		cli,
	};
};

const countBy = (rows, key) => {
	const map = new Map();
	for (const row of rows) map.set(row[key], (map.get(row[key]) ?? 0) + 1);

	return [...map.entries()].map(([value, count]) => ({ value, count }));
};

/** The page's three kinds, in reading order — the only kinds a row may carry. */
const PAGE_KINDS = Object.freeze([
	{ id: PAGE_KIND.Duplicate, label: "Duplicates" },
	{ id: PAGE_KIND.Group, label: "Group of duplicates" },
	{ id: PAGE_KIND.Partial, label: "Partials" },
]);

/** The page's label for a row kind. */
const pageLabel = (kind: string): string => PAGE_KINDS.find((entry) => entry.id === kind)?.label ?? kind;

/** A number the engine stated, or nothing; the page prints a dash for nothing. */
const num = (value) => (Number.isFinite(value) ? value : undefined);

/** The engine's own decision, handed to the page WHOLE: the terms the verdict panel prints. */
const engineOf = (decision) => ({
	similarity: num(decision?.similarity),
	categories: Array.isArray(decision?.categories)
		? decision.categories.map((category) => ({
				id: category.id,
				weight: num(category.weight) ?? 0,
				score: num(category.score) ?? 0,
				scoreWeightTotal: num(category.scoreWeightTotal) ?? 0,
				items: Array.isArray(category.items) ? category.items : [],
			}))
		: [],
	mass: num(decision?.mass),
	n: num(decision?.n),
	k: num(decision?.k),
	validity: num(decision?.validity),
	volume: num(decision?.volume),
	confidence: num(decision?.confidence),
	score: num(decision?.score),
	threshold: num(decision?.threshold),
	match: decision?.match === true,
});

/** The scoring model, as the engine is configured to run. */
const configOf = (weights, thresholds) => ({
	categories: Object.entries(CATEGORIES).map(([id, category]) => ({
		id,
		label: CATEGORY_LABEL[id] ?? id,
		weight: weights[id] ?? category.weight,
		rules: Object.entries(category.rules).map(([ruleId, rule]) => ({
			id: ruleId,
			label: ruleLabel(ruleId),
			scoreWeight: rule.scoreWeight,
			evidenceWeight: rule.evidenceWeight,
		})),
	})),
	confidence: CONFIDENCE,
	threshold: thresholds.error ?? THRESHOLD,
});

const collectOverviewData = ({ comp, repoRoot, config = {}, catalogPath = null, notices = [], generatedAt }: any) => {
	const rows = comp.rows ?? rowsOf(comp);
	const candidates = new Map((comp.entities ?? []).map((entity) => [`${entity.sourceFile}#${entity.name}`, entity]));
	// THE LINKS AND THE MODELS ARE THE REPORT PHASE'S OWN.
	const pairLanes = comp.pairLanes;

	// The page's rows: one per pair, in the page's three kinds.
	const pageRows = [];
	for (const row of rows) {
		const kind = pageKindOf(row.kind);
		if (!kind) continue;
		const { confidence, ...rest } = row;
		pageRows.push({
			...rest,
			kind,
			label: pageLabel(kind),
			tier: tierOf(row),
			score: row.decision?.score ?? confidence ?? null,
		});
	}

	const pairs = [];
	const pairsById = new Map();
	for (const row of pageRows) {
		if (!DIFFABLE.has(row.kind)) continue;
		const pair = buildPair({ row, candidates, pairLanes, root: repoRoot });
		if (!pair) continue;
		pairs.push(pair);
		pairsById.set(row.id, pair.rowId);
	}
	const withPair = pageRows.map((row) => ({
		...row,
		hasPair: pairsById.has(row.id),
		pairId: row.id,
	}));

	const groups = buildGroups(withPair);
	const folders = buildFolders(withPair);

	// ── one row per group of duplicates ──────────────────────────────────────────
	const groupsOfDuplicates = (comp.groupsOfDuplicates ?? []).map((group) => {
		const members = (group.members ?? []).map((member) => relMember(repoRoot, member));

		return {
			name: groupLabel(members),
			members,
			canonical: group.canonical ? relMember(repoRoot, group.canonical) : null,
			pairs: (group.pairs ?? []).map((pair) => ({
				...pair,
				a: relMember(repoRoot, pair.a),
				b: relMember(repoRoot, pair.b),
			})),
			suggestion: group.suggestion ?? null,
		};
	});

	const placeId = (place) => (place ? `${place.path}#${place.name}` : "");
	const placeOfId = (id) => {
		const at = id.lastIndexOf("#");
		const file = at < 0 ? id : id.slice(0, at);
		const name = at < 0 ? "—" : id.slice(at + 1);
		const entity = candidates.get(`${file}#${name}`) as { line?: number; endLine?: number; kind?: string } | undefined;

		return {
			name,
			path: file,
			line: entity?.line ?? null,
			endLine: entity?.endLine ?? entity?.line ?? null,
			kind: entity?.kind ?? null,
		};
	};

	// The engine's answer per pair, keyed both ways.
	const entityKey = (entity) => `${entity?.sourceFile ?? entity?.path ?? ""}#${entity?.name ?? ""}`;
	const engineByPair = new Map();
	for (const match of comp.matches ?? []) {
		const a = entityKey(match.a);
		const b = entityKey(match.b);
		if (a === "" || b === "") continue;
		const engine = engineOf(match.decision);
		engineByPair.set(`${a}=>${b}`, engine);
		engineByPair.set(`${b}=>${a}`, engine);
	}
	const engineOfRow = (row) => (row.left && row.right ? engineByPair.get(`${placeId(row.left)}=>${placeId(row.right)}`) : undefined);

	const groupRows = [];
	const foldedIds = new Set();
	// A member of a group is drawn by the group row: every row filed at that
	// declaration is folded, whatever its kind.
	const foldedMembers = new Set();
	// The ONE sentence a group prints: the rule and its tabs show the same string.
	const foldedMessages = new Map();
	for (const group of groupsOfDuplicates) {
		if ((group.members ?? []).length < DEFAULTS.groupMinMembers) continue;
		const plan = planGroup(group, withPair);
		if (plan === null) continue;
		const chosen = withPair.find((row) => row.id === plan.chosen.pairId);
		if (!chosen) continue;

		const sources = plan.tabs.flatMap((tab) => {
			const row = withPair.find((entry) => entry.id === tab.pairId);
			if (row === undefined) return [];
			const lanes = pairLanes?.get(pairKeyOf(row.left, row.right));
			if (lanes === undefined) return [];

			return [{ leftPath: String(row.left?.path ?? ""), rightPath: String(row.right?.path ?? ""), links: lanes.links }];
		});
		const message = groupMessageOf({ connections: groupConnectionsOf(sources) });
		const id = `group:${plan.anchor}`;
		const pair = pairs.find((entry) => entry.rowId === plan.chosen.pairId) ?? null;
		const opened = { left: placeOfId(plan.anchor), right: placeOfId(plan.tabs[0]?.member ?? plan.chosen.member) };
		// THE ROW PRINTS THE DECISION IT OPENS: the verdict panel under it is that
		// pair's engine answer, so the row's score is that answer's score.
		const openedScore = engineOfRow(opened)?.score ?? plan.score ?? undefined;
		groupRows.push({
			...chosen,
			id,
			kind: PAGE_KIND.Group,
			label: pageLabel(PAGE_KIND.Group),
			// ADD TO THE GROUP AND NOT ITS CHOICE: the page and the rule print the
			// same sentence, so the CLI block cannot fall back to the pair's text.
			message,
			// A group is as loud as its loudest pair and as weak as its weakest one.
			tier: plan.hasError ? TIER.Error : "warning",
			score: openedScore,
			clusterScore: plan.score ?? undefined,
			left: { ...placeOfId(plan.anchor), side: "a" },
			right: { ...placeOfId(plan.tabs[0]?.member ?? plan.chosen.member), side: "b" },
			// Every other member is switchable: its own pair, or the strongest pair
			// that still joins it to the group when it has no pair to the anchor.
			members: plan.tabs.map((tab) => ({
				...placeOfId(tab.member),
				id: tab.pairId,
				rowId: tab.pairId,
				direct: tab.direct,
				score: tab.score ?? undefined,
			})),
			clusterMembers: plan.tabs.map((tab) => ({
				...placeOfId(tab.member),
				id: tab.pairId,
				score: tab.score ?? undefined,
			})),
			groupId: id,
			pairs: group.pairs.length,
			hasPair: pair !== null,
			pairId: pair === null ? null : id,
		});
		if (pair) {
			// The group row opens the chosen pair's page, but its «CLI Output» block is
			// the GROUP's message. The group's entry is ADDED beside the pair it opens.
			pairs.push({ ...pair, rowId: id, cli: message });
		}
		foldedMembers.add(plan.anchor);
		for (const tab of plan.tabs) foldedMembers.add(tab.member);
		for (const foldedId of plan.foldedIds) {
			foldedIds.add(foldedId);
			foldedMessages.set(foldedId, message);
		}
	}

	// A member of a group keeps its pair page (the switcher links to it) but is
	// not a row of its own: the group row carries the kind and the switchable side.
	const members = withPair.map((row) =>
		foldedIds.has(row.id) || foldedMembers.has(placeId(row.left))
			? { ...row, kind: PAGE_KIND.Group, folded: true, message: foldedMessages.get(row.id) ?? row.message }
			: row,
	);
	const allRows = [...members, ...groupRows].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
	// A folded member is drawn by its group row: it is not a row of the list.
	const listed = allRows.filter((row) => row.folded !== true);
	const folderCount = (node) => 1 + node.children.reduce((sum, child) => sum + folderCount(child), 0);
	const roots = new Set(rows.map((row) => (row.left?.path ?? "").split("/")[0]).filter(Boolean));
	const weights = { ...DEFAULT_WEIGHTS, ...(config.weights ?? {}) };
	const thresholds = { ...DEFAULT_THRESHOLDS, ...(config.thresholds ?? {}) };

	const decisions = {};
	for (const row of allRows) {
		const engine = engineOfRow(row);
		if (engine) decisions[row.id] = engine;
	}

	return {
		meta: {
			tool: pkg.name,
			version: pkg.version,
			repoRoot,
			repoName: path.basename(repoRoot),
			generatedAt: generatedAt ?? new Date().toISOString(),
			catalogPath: catalogPath ? path.relative(repoRoot, catalogPath) : null,
			weights,
			thresholds,
			tabs: NAV,
			filesScanned: comp.files ?? 0,
			entityCount: comp.entityCount ?? 0,
			roots: [...roots],
			notices,
		},
		stats: {
			// One per row the page lists: a folded member is drawn by its group row.
			findings: listed.length,
			pairs: pairsById.size,
			groups: groups.length,
			folders: folderCount(folders),
		},
		kinds: PAGE_KINDS.map((kind) => ({
			...kind,
			count: listed.filter((row) => row.kind === kind.id).length,
		})),
		signals: SIGNALS.map((s) => ({ key: s.key, label: s.label, short: s.short, color: s.color, what: s.what })),
		findings: allRows,
		pairs,
		groups,
		folders,
		decisions,
		config: configOf(weights, thresholds),
	};
};

export { collectOverviewData, spanForPlace, buildPair, countBy, DIFFABLE };
