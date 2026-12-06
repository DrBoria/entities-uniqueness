"use strict";

// Assemble the ONE JSON payload the overview renders.
//
// The MODEL states facts only: the two source spans (raw lines), the SEMANTIC
// member links (which name matches which, per signal), the per-signal scores, the
// decision and the CLI block. It computes NO diff, NO character range, NO mark —
// code-diff does all of that in the browser from these facts. The HTML file is
// self-contained: openable from disk, no server, no network, no sidecar files.

import * as path from "node:path";
import * as pkg from "@md-code/entities-uniqueness/package.json";
import { DEFAULT_WEIGHTS, DEFAULT_THRESHOLDS } from "@md-code/entities-uniqueness/decision-maker";
import { CATEGORIES, CONFIDENCE, DEFAULTS, THRESHOLD } from "@md-code/entities-uniqueness/config/defaults";

import { describeComp } from "@md-code/entities-uniqueness/report/errorTypes/index";
import {
	CATEGORY_LABEL,
	SIGNALS,
	ruleLabel,
} from "@md-code/entities-uniqueness/report/errorTypes/vocabulary/labels";
import { buildGroups } from "./groups";
import { buildFolders } from "./folders";
import { planGroup } from "./group-plan";
import * as source from "./source";
import { pairKeyOf } from "@md-code/entities-uniqueness/links/table";
import { groupConnectionsOf, groupMessageOf } from "@md-code/entities-uniqueness/report/group-message";
import { PAGE_KIND, TIER, pageKindOf } from "@md-code/entities-uniqueness/constants";
import { NAV } from "./tabs";

// A page finding is a pair the reader can open side by side: a copy and a
// fragment of a bigger shape. Everything else the engine measures (a weak
// similarity, an alias, a filtered pair) is CLI evidence, not a page row.
const DIFFABLE = new Set([PAGE_KIND.Duplicate, PAGE_KIND.Partial]);

// The tier the page prints: the ESLint severity the same finding carries. `error`
// and `warning` are the only two words the page knows, so an "off" kind cannot
// reach a row (it was filtered out above, by `pageKindOf`).
//
// The page's seriousness is the verdict's OWN tier: the user's thresholds decided
// it in the build, and the page must not re-derive it from the kind (a duplicate
// can be a warning, a partial an error).
const tierOf = (finding) => (finding.tier === TIER.Error ? "error" : "warning");

const abs = (repoRoot, relPath) => (path.isAbsolute(relPath) ? relPath : path.resolve(repoRoot, relPath));

// EVERY path the page prints is POSIX and relative to the scanned root — the same
// spelling the Findings table uses. A page opened from disk is not a directory
// listing: an absolute path leaks the machine that wrote it and scrolls the row.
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

// A span is the raw lines of the file at the numbers the parser reported. The
// view aligns them; the model only reads them.
const spanForPlace = (repoRoot, item) => {
	if (!item || !item.path) return null;
	const span = source.spanOf(abs(repoRoot, item.path), item.line, item.endLine ?? item.line);

	return {
		name: item.name ?? null,
		path: item.path,
		line: item.line ?? span.startLine,
		startLine: span.startLine,
		endLine: span.endLine,
		lines: span.lines.map((l) => l.text),
		missing: span.missing,
	};
};

/** The string list a finding carries under one evidence key. */
const stringsOf = (value: unknown): readonly string[] =>
	Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const buildPair = ({ finding, repoRoot, candidates, pairFacts }) => {
	const left = spanForPlace(repoRoot, finding.left);
	const right = spanForPlace(repoRoot, finding.right);
	if (!left || !right || left.missing || right.missing) return null;

	// THE LINKS ARE READ, NEVER RE-RESOLVED: the build already called
	// `linksBySignal` for this pair, and the page draws that answer — the same one
	// the markdown report printed .
	const facts = pairFacts?.get(pairKeyOf(finding.left, finding.right));
	if (!facts) return null;
	// THE PAGE'S «CLI OUTPUT» IS THE RULE'S MESSAGE, BYTE FOR BYTE: the sentence
	// the finding already carries, never a markdown rendering of it.
	const cli = String(finding.message ?? "");

	return {
		findingId: finding.id,
		kind: finding.kind,
		columns: [{ path: finding.left.path }, { path: finding.right?.path }],
		left,
		right,
		// SEMANTIC links per signal: code-diff resolves them into drawn lanes.
		links: facts.links,
		// The scores behind each tab's legend (no ranges, no rows).
		analysis: facts.analysis,
		// The shared imported types the pair was compared WITHOUT: the pair screen
		// states them under the verdict with one line of words.
		excluded: stringsOf(finding.evidence?.excluded),
		cli,
	};
};

const countBy = (findings, key) => {
	const map = new Map();
	for (const finding of findings) map.set(finding[key], (map.get(finding[key]) ?? 0) + 1);

	return [...map.entries()].map(([value, count]) => ({ value, count }));
};

/** The page's three kinds, in reading order — the only kinds a row may carry. */
const PAGE_KINDS = Object.freeze([
	{ id: PAGE_KIND.Duplicate, label: "Duplicates" },
	{ id: PAGE_KIND.Group, label: "Group of duplicates" },
	{ id: PAGE_KIND.Partial, label: "Partials" },
]);

/** The page's label for a finding kind. */
const pageLabel = (kind: string): string => PAGE_KINDS.find((entry) => entry.id === kind)?.label ?? kind;

/** A number the engine stated, or nothing; the page prints a dash for nothing. */
const num = (value) => (Number.isFinite(value) ? value : undefined);

/**
 * The engine's own decision, handed to the page WHOLE: the terms the verdict
 * panel prints and, inside every category, the scored rules it was made of. The
 * values are read, never re-derived.
 */
const engineOf = (decision) => ({
	similarity: num(decision?.similarity),
	categories: Array.isArray(decision?.categories)
		? decision.categories.map((category) => ({
				id: category.id,
				weight: num(category.weight) ?? 0,
				score: num(category.score) ?? 0,
				scoreWeightTotal: num(category.scoreWeightTotal) ?? 0,
				// Every scored observation of the category: WHAT was compared, per rule.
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
	const findings = comp.findings ?? describeComp(comp);
	const candidates = new Map((comp.entities ?? []).map((entity) => [`${entity.sourceFile}#${entity.name}`, entity]));
	// THE LINKS AND THE MODELS ARE THE BUILD'S OWN. `pairFacts` is what the report
	// phase resolved once with `linksBySignal`; the page neither re-analyzes the
	// pair nor re-resolves a link, it draws the stored answer.
	const pairFacts = comp.pairFacts;

	// The page's rows: one per pair, in the page's three kinds, each carrying the
	// severity the CLI printed for the same finding.
	const pageFindings = [];
	for (const finding of findings) {
		const kind = pageKindOf(finding.kind);
		if (!kind) continue;
		const { confidence, ...row } = finding;
		pageFindings.push({
			...row,
			kind,
			label: pageLabel(kind),
			tier: tierOf(finding),
			score: finding.decision?.score ?? confidence ?? null,
		});
	}

	const pairs = [];
	const pairsById = new Map();
	for (const finding of pageFindings) {
		if (!DIFFABLE.has(finding.kind)) continue;
			const pair = buildPair({ finding, repoRoot, candidates, pairFacts });
		if (!pair) continue;
		pairs.push(pair);
		pairsById.set(finding.id, pair.findingId);
	}
	const withPair = pageFindings.map((finding) => ({
		...finding,
		hasPair: pairsById.has(finding.id),
		pairId: finding.id,
	}));

	const groups = buildGroups(withPair);
	const folders = buildFolders(withPair);

	// ── one row per group of duplicates ──────────────────────────────────────────
	// The CLI's own group list is the source: a group row is a pair row whose right
	// side is switchable — the canonical entity on the left, the strongest member on
	// the right, every member offered by the switcher. `pairs` below is the number of
	// pairs the run kept for the group, so nothing here re-counts the members.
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

	// The engine's answer per pair, keyed both ways: the panel prints the very
	// numbers the run decided with, and never re-scores a pair.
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
	const engineOfFinding = (finding) =>
		finding.left && finding.right ? engineByPair.get(`${placeId(finding.left)}=>${placeId(finding.right)}`) : undefined;

	const groupFindings = [];
	const foldedIds = new Set();
	// A member of a group is drawn by the group row: every finding filed at that
	// declaration is folded, whatever its kind.
	const foldedMembers = new Set();
	// The ONE sentence a group prints: the rule and its tabs show the same string.
	const foldedMessages = new Map();
	for (const group of groupsOfDuplicates) {
		if ((group.members ?? []).length < DEFAULTS.groupMinMembers) continue;
		// EVERY pair between two members is folded, a pair of two non-anchor
		// members included: the group row is the only row the list shows for it.
		const plan = planGroup(group, withPair);
		if (plan === null) continue;
		const chosen = withPair.find((finding) => finding.id === plan.chosen.pairId);
		if (!chosen) continue;

		const sources = plan.tabs.flatMap((tab) => {
			const finding = withPair.find((entry) => entry.id === tab.pairId);
			if (finding === undefined) return [];
			const facts = pairFacts?.get(pairKeyOf(finding.left, finding.right));
			if (facts === undefined) return [];

			return [{ leftPath: String(finding.left?.path ?? ""), rightPath: String(finding.right?.path ?? ""), links: facts.links }];
		});
		const message = groupMessageOf({ connections: groupConnectionsOf(sources) });
		const id = `group:${plan.anchor}`;
		const pair = pairs.find((entry) => entry.findingId === plan.chosen.pairId) ?? null;
		groupFindings.push({
			...chosen,
			id,
			kind: PAGE_KIND.Group,
			label: pageLabel(PAGE_KIND.Group),
			// ADD TO THE GROUP AND NOT ITS CHOICE: the page and the rule print the
			// same sentence, so the CLI block cannot fall back to the pair's text.
			message,
			// A group is as loud as its loudest pair and as weak as its weakest one.
			tier: plan.hasError ? TIER.Error : "warning",
			score: plan.score ?? undefined,
			clusterScore: plan.score ?? undefined,
			left: { ...placeOfId(plan.anchor), side: "a" },
			// The row opens on its FIRST tab: the CLI message names the members in
			// that same order, so the row's right side is the first one.
			right: { ...placeOfId(plan.tabs[0]?.member ?? plan.chosen.member), side: "b" },
			// Every other member is switchable: its own pair, or the strongest pair
			// that still joins it to the group when it has no pair to the anchor.
			members: plan.tabs.map((tab) => ({
				...placeOfId(tab.member),
				id: tab.pairId,
				findingId: tab.pairId,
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
			// the GROUP's message. The group's entry is ADDED beside the pair it opens:
			// a member tab still needs its own board under its own id.
			pairs.push({ ...pair, findingId: id, cli: message });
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
	const members = withPair.map((finding) =>
		foldedIds.has(finding.id) || foldedMembers.has(placeId(finding.left))
			? { ...finding, kind: PAGE_KIND.Group, folded: true, message: foldedMessages.get(finding.id) ?? finding.message }
			: finding,
	);
	const rows = [...members, ...groupFindings].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
	// A folded member is drawn by its group row: it is not a row of the list, so
	// the counters and the kind chips count exactly the rows a reader can see.
	const listed = rows.filter((finding) => finding.folded !== true);
	const folderCount = (node) => 1 + node.children.reduce((sum, child) => sum + folderCount(child), 0);
	const roots = new Set(findings.map((f) => (f.left?.path ?? "").split("/")[0]).filter(Boolean));
	const weights = { ...DEFAULT_WEIGHTS, ...(config.weights ?? {}) };
	const thresholds = { ...DEFAULT_THRESHOLDS, ...(config.thresholds ?? {}) };

	const decisions = {};
	for (const finding of rows) {
		const engine = engineOfFinding(finding);
		if (engine) decisions[finding.id] = engine;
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
			// One per row the page lists: a folded member is drawn by its group
			// row, and that row is one finding of the list.
			findings: listed.length,
			pairs: pairsById.size,
			groups: groups.length,
			folders: folderCount(folders),
		},
		kinds: PAGE_KINDS.map((kind) => ({
			...kind,
			count: listed.filter((finding) => finding.kind === kind.id).length,
		})),
		signals: SIGNALS.map((s) => ({ key: s.key, label: s.label, short: s.short, color: s.color, what: s.what })),
		findings: rows,
		pairs,
		groups,
		folders,
		decisions,
		config: configOf(weights, thresholds),
	};
};

export { collectOverviewData, spanForPlace, buildPair, countBy, DIFFABLE };
