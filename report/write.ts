"use strict";

// THE ARTIFACTS: what a finished build leaves on disk next to the database.
//
//   entities-catalog.json        the envelope + pairs + pairs to compare + facts
//   entities-overview.html       the page (only when the rule options ask for a path)
//   entities-pairs/<file>.json   the pairs that touch one file (only when asked)
//
// This module only WRITES. It takes the object the build returns and the same
// options the rule got, so the shape of the catalog is defined in one place and the
// page is rendered by the existing `report/user-report` renderer, unchanged.

import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";

import { writeJson } from "@md-code/utils/json/node";
import { relPosix } from "@md-code/utils/fs";
import { CODE, KIND } from "@md-code/entities-uniqueness/constants";
import { pairKeyOf } from "@md-code/entities-uniqueness/links/table";
import { signalScore } from "@md-code/entities-uniqueness/report/findings";
import { renderEntityReport } from "./index";

const lazyRequire = createRequire(__filename);

const serializeEntity = (e) => ({
	id: e.id,
	name: e.name,
	kind: e.kind,
	sourceFile: e.sourceFile,
	line: e.line,
	endLine: e.endLine,
	exported: e.exported,
	framework: e.framework,
	properties: e.properties,
	methods: e.methods,
	extends: e.extends,
	implements: e.implements,
	complexity: e.complexity,
	// The facts the values/inheritance signals and the live rule need.
	values: e.values,
	valueTree: e.valueTree,
	aliasOf: e.aliasOf,
	typeText: e.typeText,
	storeModel: e.storeModel,
	modelName: e.modelName,
});

// The envelope: run metadata plus the serialized entities. Pairs and the
// rest are added by `catalogOf` below — the envelope alone is also what an editor
// needs to answer "which entities exist".
const buildCatalogEnvelope = ({ root, weights, thresholds, files, entities }) => ({
	generatedAt: new Date().toISOString(),
	root,
	weights,
	thresholds,
	files,
	entityCount: entities.length,
	entities: entities.map(serializeEntity),
});

// One side of a match: the identity plus the RANGE. A side without `endLine` is one
// line of code, and a one-line side has nothing to compare.
const matchSide = (e) => ({
	name: e.name,
	sourceFile: e.sourceFile,
	line: e.line,
	endLine: e.endLine,
	kind: e.kind,
	framework: e.framework,
});

const signalScores = (signals) =>
	Object.fromEntries(Object.entries(signals).map(([key, signal]) => [key, signalScore(signal)]));

const pairRecord = (m, links = []) => ({
	a: matchSide(m.a),
	b: matchSide(m.b),
	confidence: m.decision.confidence,
	// The KIND is geometry (equal sets / strict subset), the TIER is seriousness
	// (the user's thresholds). The catalog stores both; the page reads both.
	kind: m.kind ?? m.decision.kind ?? null,
	tier: m.tier,
	reason: m.reason,
	signals: signalScores(m.decision.signals),
	// THE SEMANTIC LINKS, as the build resolved them once — the same rows the
	// markdown report printed and the page draws, `{ signal, name, aLine, bLine }`.
	links,
});

// The links the build stored for this verdict; `[]` when the pair was never
// resolved (a side whose source could not be read).
const linksOfMatch = (result, m) => result.pairFacts?.get(pairKeyOf(m.a, m.b))?.table ?? [];

const factsOf = (facts) =>
	(facts || []).map((f) =>
		f.type === "inclusion"
			? { type: f.type, parent: f.parent.name, child: f.child.name, score: f.score, rawMetrics: f.rawMetrics }
			: {
					type: f.type,
					left: f.left.name,
					right: f.right.name,
					shared: f.shared,
					score: f.score,
					suggest: f.suggest,
					rawMetrics: f.rawMetrics,
				},
	);

// An entity id as the catalog spells it: the source file relative to `root`, then the
// entity name after `#` (`duplicates/a.ts#WorkspaceConfiguration`). Group members, a
// canonical and both sides of a pair are written this way, so a reader never has to
// strip the sheet's absolute prefix itself.
const entityId = (root) => (id) => {
	if (typeof id !== "string" || id === "") return id ?? null;
	const hash = id.lastIndexOf("#");
	const file = hash === -1 ? id : id.slice(0, hash);
	const name = hash === -1 ? "" : id.slice(hash + 1);
	const relative = path.isAbsolute(file) ? relPosix(root, file) : file;

	return name === "" ? relative : `${relative}#${name}`;
};

// The groups the run concluded, next to the pairs they were folded from: a group is a
// conclusion of the run, and a reference sheet asserts it as one (a sheet that names a
// group must FAIL when the group is absent, not pass for lack of a row).
const groupRecord = (config, group) => {
	const id = entityId(config.root);

	return {
		name: group.name ?? null,
		members: (group.members || []).map(id),
		canonical: group.canonical ? id(group.canonical) : null,
		pairs: (group.pairs || []).map((pair) => [id(pair.a), id(pair.b)]),
		suggestion: group.suggestion ?? null,
	};
};

// The extract-tier pairs, in the `path:line:code` identity a sheet compares a partial
// by. The code is the `messageId` the rule prints for the same finding, so a sheet
// reads the same word in `findings` and in `partials`.
// The id a partial carries everywhere else: `extract` is the code whose sentence
// says "shares a large part", so a partial must not be labelled `duplicate`.
const partialRecord = (m) => ({
	path: m.a.sourceFile,
	line: m.a.line,
	code: CODE.Partial,
	name: m.a.name,
	against: { name: m.b.name, path: m.b.sourceFile, line: m.b.line },
});

const catalogOf = (config, result) => ({
	...buildCatalogEnvelope({
		root: config.root,
		weights: config.weights,
		thresholds: config.thresholds,
		files: result.files,
		entities: result.entities,
	}),
	matches: result.matches.map((m) => pairRecord(m, linksOfMatch(result, m))),
	pairsToCompare: (result.pairsToCompare || []).map((c) => ({
		a: { name: c.a.name, sourceFile: c.a.sourceFile, line: c.a.line },
		b: { name: c.b.name, sourceFile: c.b.sourceFile, line: c.b.line },
		kind: c.kind,
		rawMetrics: c.rawMetrics,
	})),
	facts: factsOf(result.facts),
	groupsOfDuplicates: (result.groupsOfDuplicates || []).map((group) => groupRecord(config, group)),
	partials: result.matches.filter((m) => m.kind === KIND.Partial).map(partialRecord),
});

const catalogPathOf = (option, root) =>
	option ? (path.isAbsolute(option) ? option : path.resolve(root, option)) : path.join(root, "reports/entities-catalog.json");

// One file per source file that has at least one pair: `<file>.json` with the pairs
// touching it. The name is flattened (`a/b/c.ts` → `a__b__c.ts`) so a report folder
// stays one level deep on every platform.
const writePairs = (dir, matches, result) => {
	const byFile = new Map();
	for (const m of matches) {
		for (const side of [m.a, m.b]) {
			if (!side.sourceFile) continue;
			const list = byFile.get(side.sourceFile) || [];
			list.push(pairRecord(m, linksOfMatch(result, m)));
			byFile.set(side.sourceFile, list);
		}
	}
	let written = 0;
	for (const [file, pairs] of byFile) {
		const name = `${file.split("/").join("__")}.json`;
		writeJson(path.join(dir, name), { file, pairs });
		written += 1;
	}

	return written;
};

// The page is rendered by the existing renderer; a failure to render must not fail a
// build whose database is already correct, so it is reported and skipped.
const writePage = (config, result, catalogPath) => {
	if (!config.overview) return null;
	try {
		const { collectOverviewData, writeOverview } = lazyRequire("./user-report");
		const comp = { ...result, ignoredMembers: config.ignoredMembers, tuning: config.tuning };
		const data = collectOverviewData({ comp, repoRoot: config.root, config, catalogPath });
		const out = path.isAbsolute(config.overview) ? config.overview : path.resolve(config.root, config.overview);

		return writeOverview(data, out).path;
	} catch (err) {
		say(`[entities-uniqueness] overview not written: ${err instanceof Error ? err.message : String(err)}`);

		return null;
	}
};

const writeReports = (config, result) => {
	const catalogPath = catalogPathOf(config.out, config.root);
	writeJson(catalogPath, catalogOf(config, result));
	const pairs = config.pairs ? writePairs(path.join(path.dirname(catalogPath), "entities-pairs"), result.matches, result) : 0;
	const overviewPath = writePage(config, result, catalogPath);

	return { catalogPath, overviewPath, pairs };
};

// A line to the real stderr, SYNCHRONOUSLY. `console.error` (and a worker's
// `process.stderr.write`, which is piped to the parent) buffers the line, so the
// worker is torn down before it drains and the summary never reaches the terminal.
// fd 2 is process-wide: the write is a syscall, not a queued chunk.
const say = (text: string): void => {
	fs.writeSync(2, text.endsWith("\n") ? text : `${text}\n`);
};

// The terminal summary: the same text `main.ts --report` printed, to stderr, so the
// CLI's own output stays the findings ESLint prints.
const terminalSummary = (config, result, written) => {
	try {
		const text = renderEntityReport({ ...result, root: config.root, ignoredMembers: config.ignoredMembers, tuning: config.tuning }, Boolean(config.verbose));
		if (text) say(text);
	} catch {
		// A report is a courtesy; the database and the findings are the answer.
	}
	const files = written ? `; catalog → ${written.catalogPath}` : "";

	return `${result.files} file(s), ${result.entityCount} entit${result.entityCount === 1 ? "y" : "ies"}, ${result.matches.length} pair(s)${files}`;
};

export { terminalSummary, writeReports, say };
