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

import { describeComp } from "@md-code/entities-uniqueness/report/errorTypes/index";
import { findingText } from "@md-code/entities-uniqueness/report/cli-report";
import { SIGNALS } from "@md-code/entities-uniqueness/report/errorTypes/vocabulary/labels";
import { buildGroups } from "./groups";
import { buildFolders } from "./folders";
import * as source from "./source";
import { pairKeyOf } from "@md-code/entities-uniqueness/links/table";
import { PAGE_KIND, TIER, pageKindOf } from "@md-code/entities-uniqueness/constants";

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

const buildPair = ({ finding, repoRoot, candidates, opts, pairFacts }) => {
	const left = spanForPlace(repoRoot, finding.left);
	const right = spanForPlace(repoRoot, finding.right);
	if (!left || !right || left.missing || right.missing) return null;

	// THE LINKS ARE READ, NEVER RE-RESOLVED: the build already called
	// `linksBySignal` for this pair, and the page draws that answer — the same one
	// the markdown report printed and the catalog stored.
	const facts = pairFacts?.get(pairKeyOf(finding.left, finding.right));
	if (!facts) return null;
	const cli = findingText(finding, candidates, { ...opts, pairFacts });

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
		cli,
	};
};

const countBy = (findings, key) => {
	const map = new Map();
	for (const finding of findings) map.set(finding[key], (map.get(finding[key]) ?? 0) + 1);

	return [...map.entries()].map(([value, count]) => ({ value, count }));
};

const collectOverviewData = ({ comp, repoRoot, config = {}, catalogPath = null, notices = [], generatedAt }: any) => {
	const findings = comp.findings ?? describeComp(comp);
	const candidates = new Map((comp.entities ?? []).map((entity) => [`${entity.sourceFile}#${entity.name}`, entity]));
	const opts = {
		ignoredMembers: comp.ignoredMembers ?? config.ignoredMembers ?? [],
		tuning: comp.tuning ?? config.tuning ?? {},
	};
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
		pageFindings.push({ ...finding, kind, tier: tierOf(finding) });
	}

	const pairs = [];
	const pairsById = new Map();
	for (const finding of pageFindings) {
		if (!DIFFABLE.has(finding.kind)) continue;
		const pair = buildPair({ finding, repoRoot, candidates, opts, pairFacts });
		if (!pair) continue;
		pairs.push(pair);
		pairsById.set(finding.id, pair.findingId);
	}
	const withPair = pageFindings.map((finding) => ({ ...finding, hasPair: pairsById.has(finding.id) }));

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
	const findingBetween = (left, right) =>
		withPair.find(
			(finding) =>
				(placeId(finding.left) === left && placeId(finding.right) === right) ||
				(placeId(finding.left) === right && placeId(finding.right) === left),
		) ?? null;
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

	const groupFindings = [];
	for (const group of groupsOfDuplicates) {
		const canonicalId = group.canonical ?? group.members[0];
		if (!canonicalId) continue;
		const switchable = group.members
			.filter((member) => member !== canonicalId)
			.map((member) => ({ member, finding: findingBetween(canonicalId, member) }))
			.filter((entry) => entry.finding !== null)
			.sort((left, right) => (right.finding.confidence ?? 0) - (left.finding.confidence ?? 0));
		const chosen = switchable[0];
		if (!chosen) continue;

		const confidences = switchable.map((entry) => entry.finding.confidence ?? 0);
		const id = `group:${canonicalId}`;
		const pair = pairs.find((entry) => entry.findingId === chosen.finding.id) ?? null;
		groupFindings.push({
			...chosen.finding,
			id,
			kind: PAGE_KIND.Group,
			// A group is as loud as its loudest pair and as weak as its weakest one.
			tier: switchable.some((entry) => entry.finding.tier === "error") ? "error" : "warning",
			confidence: Math.min(...confidences),
			left: { ...placeOfId(canonicalId), side: "a" },
			right: { ...placeOfId(chosen.member), side: "b" },
			members: switchable.map((entry) => ({
				...placeOfId(entry.member),
				findingId: entry.finding.id,
				confidence: entry.finding.confidence,
			})),
			clusterMembers: switchable.map((entry) => ({
				...placeOfId(entry.member),
				id: entry.finding.id,
				confidence: entry.finding.confidence,
			})),
			groupId: id,
			pairs: group.pairs.length,
			hasPair: true,
			pairId: id,
		});
		if (pair) pairs.push({ ...pair, findingId: id });
	}

	const rows = [...withPair, ...groupFindings].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
	const folderCount = (node) => 1 + node.children.reduce((sum, child) => sum + folderCount(child), 0);
	const roots = new Set(findings.map((f) => (f.left?.path ?? "").split("/")[0]).filter(Boolean));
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
			weights,
			thresholds,
			filesScanned: comp.files ?? 0,
			entityCount: comp.entityCount ?? 0,
			roots: [...roots],
			notices,
		},
		stats: {
			findings: rows.length,
			duplicates: rows.filter((f) => f.kind === PAGE_KIND.Duplicate).length,
			partials: rows.filter((f) => f.kind === PAGE_KIND.Partial).length,
			groups: groupFindings.length,
			pairs: pairs.length,
			folders: folderCount(folders),
		},
		// the groups the engine folded, each with its canonical member and the pairs
		// it was built from — the page turns every one of them into a `group` row
		groupsOfDuplicates,
		byKind: countBy(rows, "kind"),
		signals: SIGNALS.map((s) => ({ key: s.key, label: s.label, short: s.short, color: s.color, what: s.what })),
		findings: rows,
		pairs,
		groups,
		folders,
		decisions: { weights, thresholds },
	};
};

export { collectOverviewData, spanForPlace, buildPair, countBy, DIFFABLE };
