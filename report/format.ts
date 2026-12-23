"use strict";

// packages/entities-uniqueness/report/format.ts — the EU report seam (§1.2
// level 3: "decision-maker/decide.ts, report/{format.ts,page.tsx}"; §1.4 step 6:
// "ESLint → context.report() per file"). Every finding the decision-maker
// produced becomes one CLI diagnostic (`duplicate`, `groupOfDuplicates` with
// the other members named, `duplicatedPart` — §6 items 10–11) and one row of
// the EU report document the restored EU view renders.
//
// The document is the old `ReportData` shape (sections/default/report/model):
// the view reads `meta`, `stats`, `kinds`, `signals`, `findings`, `pairs`,
// `groups`, `folders`, `decisions` and `config`; every number comes from the
// new run's config and every sentence from the restored EU vocabulary.

import * as path from "node:path";

import * as pkg from "@md-code/entities-uniqueness/package.json";
import type { DiagnosticReportItem, RecordMeta } from "@md-code/eslint-plugin/rule/types";
import type {
	ReportData,
	ReportEngineDecision,
	ReportFinding,
	ReportGroup,
	ReportPair,
	ReportVerdictConfig,
} from "@md-code/sections/report";

import { EU_CATEGORIES } from "@md-code/entities-uniqueness/config/schema";
import type { EuConfig } from "@md-code/entities-uniqueness/config/schema";
import { euScoringConfigFor } from "@md-code/entities-uniqueness/decision-maker/decide";
import type { EuFinding } from "@md-code/entities-uniqueness/decision-maker/decide";
import type { EuRecordForm } from "@md-code/entities-uniqueness/normalize/tap";
import { decide as decideEvidence } from "@md-code/utils/evidence/scoring";
import type { CategoryScore, Decision, Observation } from "@md-code/utils/evidence/scoring";
import { decodeMatchBlob } from "@md-code/utils/match/blob";
import { CATEGORY_LABEL, CATEGORY_RULES, SIGNALS, ruleLabel } from "./errorTypes/vocabulary/labels.js";
import { PHRASES, fill } from "@md-code/utils/report/phrases";
import { reasonOf } from "@md-code/sections/report/words";
import { buildEuPairDetails, observationNamesOf } from "./pairs.js";
import type { EuAnalysisDocument } from "./pairs.js";
import { spanLinesOf } from "./user-report/data/source.js";
import { NAV } from "./user-report/data/tabs.js";

type ReportDecision = NonNullable<ReportFinding["decision"]>;

/** The engine decision as the document carries it: every category's terms 1:1. */
interface EngineDecisionDocument extends Omit<ReportEngineDecision, "categories"> {
	readonly categories?: readonly CategoryScore[];
	readonly match?: boolean;
}

/** The finding's decision with the old report fields the page carries. */
interface DecisionDocument extends ReportDecision {
	readonly tier?: string;
	readonly verdict?: string;
	readonly vetoes?: readonly unknown[];
	readonly members?: Readonly<Record<string, readonly string[]>>;
	readonly headline?: string;
}

/** The stream facts the report reads: run facts, record metadata and policy. */
interface ReportStream {
	readonly rootDir: string;
	readonly indexedFileCount: number;
	readonly recordCount: number;
	readonly recordMeta: (recordId: number) => RecordMeta | null;
	readonly config: EuConfig;
	readonly readBlob: <T>(recordId: number) => T | null;
	/** The pair's match under the CURRENT form hashes of both records (§3.2
	 * rule 2); a row kept from an older form of either record is not read. */
	readonly readCachedMatches: (
		recordA: number,
		recordB: number,
		formHashA: bigint,
		formHashB: bigint,
	) => Uint8Array | null;
}

/** What the report remembers of one pair it added to the document. */
interface AddedPair {
	readonly decision: Decision | null;
	readonly members: Readonly<Record<string, readonly string[]>>;
	readonly message: string;
	readonly data: Readonly<Record<string, string | number>>;
}

interface PairBuildOptions {
	readonly message?: string;
	readonly pairLeftMeta?: RecordMeta;
	readonly pairRightMeta?: RecordMeta;
	readonly pairLeftRecord?: number;
	readonly pairRightRecord?: number;
	readonly title?: string;
	readonly detailPrefix?: string;
	/** The group id this pair's finding belongs to; a member pair names it. */
	readonly memberOf?: string;
	/** The pair's OWN verdict score, when it differs from the finding's. */
	readonly score?: number;
	/** The pair's OWN category scores, for its one short sentence. */
	readonly categories?: Readonly<Record<string, number>>;
	/** The engine's verdict score on the member pair itself, `undefined` when the
	 * run did not compare this pair. */
	readonly ownScore?: number;
	/** The engine's category scores on the member pair itself, for that pair's
	 * one short sentence. */
	readonly ownCategories?: Readonly<Record<string, number>>;
}

type SentenceMessageId = Exclude<MessageId, "groupOfDuplicates">;

/** The EU message templates, worded exactly as the restored EU vocabulary. */
const MESSAGE_TEMPLATES = {
	duplicate: "`{{app}}` repeats `{{canon}}` — score {{score}} ({{categories}})",
	groupOfDuplicates: "Group of duplicates:{{connections}}",
	duplicatedPart:
		"`{{app}}` repeats a block of `{{canon}}` — score {{score}} ({{categories}})",
} as const;

type MessageId = keyof typeof MESSAGE_TEMPLATES;

/** The three page kinds, in reading order, with the EU vocabulary's labels. */
const PAGE_KINDS = [
	{ id: "duplicate", label: "Duplicates" },
	{ id: "groupOfDuplicates", label: "Group of duplicates" },
	{ id: "duplicatedPart", label: "Partials" },
] as const;

/** The badge of the one severity a finding has: `error`. */
const SEVERITY_TEXT: Readonly<Record<string, { label: string; color: string }>> = {
	error: { label: "Error", color: "#ff6b6b" },
};

/** The result of formatting the EU findings: CLI diagnostics and the page document. */
interface FormatEuResult {
	readonly diagnostics: readonly DiagnosticReportItem[];
	readonly htmlPayload: ReportData;
}

/** The one score a reader sees: two decimals, as the EU vocabulary prints it. */
const scoreText = (score: number): string => score.toFixed(2);

/** The finding kind id of a decision-maker kind (they are the same words). */
const kindIdOf = (kind: EuFinding["kind"]): string => kind;

/** The page label of a finding kind. */
const labelOf = (kind: string): string => PAGE_KINDS.find((entry) => entry.id === kind)?.label ?? kind;

/** `methods 0.98, signature 0.91, …` — the category scores of the sentence, in the
 * product's own category order; a category the pair did not score reads 0.00. */
const categoryTextOf = (scores: Readonly<Record<string, number>>): string =>
		EU_CATEGORIES.map((id) => `${id} ${scoreText(scores[id] ?? 0)}`).join(", ");

/** One message text: the EU template with the placeholders filled. */
const sentenceOf = (messageId: MessageId, data: Readonly<Record<string, string | number>>): string =>
	MESSAGE_TEMPLATES[messageId].replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (match, key: string) => {
		const value = data[key];

		return value === undefined ? match : String(value);
	});

/** One diagnostic on the anchor record's span. */
const diagnosticAt = (
	fileKey: string,
	line: number,
	lineEnd: number,
	messageId: MessageId,
	data: Readonly<Record<string, string | number>>,
): DiagnosticReportItem => ({
	fileKey,
	line,
	column: 0,
	endLine: lineEnd,
	endColumn: 0,
	messageId,
	data,
});

/** One member of a group as the CLI prints it: where it is, its score against the anchor, and the category lines of its own pair. */
interface GroupMemberText {
	readonly name: string;
	readonly fileKey: string;
	readonly line: number;
	readonly score?: number;
	readonly detail: string;
}

/** The block of one group message: the anchor once, then one block per member. */
const connectionsOf = (anchor: RecordMeta, members: readonly GroupMemberText[]): string => {
	const lines: string[] = [`Group of duplicates for ${anchor.name}  ${anchor.fileKey}:${anchor.lineStart}`];
	for (const member of members) {
		lines.push("");
		lines.push(`${member.fileKey}:${member.line}  ${member.name}${member.score === undefined ? "" : `  ${scoreText(member.score)}`}`);
		if (member.detail !== "") lines.push(member.detail.slice(1));
	}

	return `\n${lines.join("\n")}`;
};

/** The entity identity a place prints in data attributes: `path#name`. */
const entityIdOf = (meta: RecordMeta): string => `${meta.fileKey}#${meta.name}`;

/** One place as the document carries it. */
const placeOf = (meta: RecordMeta) => ({
	name: meta.name,
	path: meta.fileKey,
	line: meta.lineStart,
});

/** The folder a file sits in. */
const folderOf = (fileKey: string): string => {
	const cut = fileKey.lastIndexOf("/");

	return cut <= 0 ? "." : fileKey.slice(0, cut);
};

/** The category weight the config carries. */
const weightOf = (config: EuConfig, category: string): number =>
	(config.weights as Readonly<Record<string, number>>)[category] ?? 0;

/** The label of one category. */
const categoryLabelOf = (id: string): string => CATEGORY_LABEL[id] ?? id;

/** The scoring model the run used, as the verdict panel prints it. */
const configOf = (config: EuConfig): ReportVerdictConfig => ({
	categories: EU_CATEGORIES.map((id) => ({
		id,
		label: CATEGORY_LABEL[id] ?? id,
		weight: weightOf(config, id),
		rules: (CATEGORY_RULES[id] ?? []).map((rule) => {
			const weight = config.ruleWeights[rule] ?? 1;
			return { id: rule, label: ruleLabel(rule), scoreWeight: weight, evidenceWeight: weight };
		}),
	})),
	confidence: {
		alpha: config.confidence.alpha,
		beta: config.confidence.beta,
		m: config.confidence.m,
		penaltyExponent: config.confidence.penaltyExponent,
		decay: config.confidence.decay,
	},
	threshold: config.threshold,
});

/** The fallback decision when a pair carries no observations in this run. */
const legacyDecisionOf = (finding: EuFinding, config: EuConfig): DecisionDocument => {
	const signals = EU_CATEGORIES.map((id) => {
		const signal = SIGNALS.find((entry) => entry.key === id);
		const weight = weightOf(config, id);

		return {
			key: id,
			label: CATEGORY_LABEL[id] ?? signal?.label ?? id,
			short: signal?.short,
			what: signal?.what,
			color: signal?.color,
			score: 0,
			n: 0,
			weight,
			contribution: 0,
			applied: false,
			evidence: [] as { key?: string; label?: string; value?: string }[],
		};
	});

	return {
		confidence: undefined,
		score: finding.score,
		tier: finding.severity,
		verdict: finding.kind,
		threshold: config.threshold,
		weights: Object.fromEntries(EU_CATEGORIES.map((id) => [id, weightOf(config, id)])),
		members: {},
		signals,
		why: [],
	};
};

/** One finding's decision: the engine's category terms and the sentences the page prints. */
const decisionOf = (
	decision: Decision | null,
	finding: EuFinding,
	config: EuConfig,
	members: Readonly<Record<string, readonly string[]>>,
): DecisionDocument => {
	if (decision === null) return legacyDecisionOf(finding, config);

	const labelOfCategory = (id: string): string => CATEGORY_LABEL[id] ?? id;
	const signals = decision.categories.map((category) => {
		const signal = SIGNALS.find((entry) => entry.key === category.id);
		return {
			key: category.id,
			label: labelOfCategory(category.id),
			short: signal?.short,
			what: signal?.what,
			color: signal?.color,
			score: category.score,
			n: category.n,
			weight: category.weight,
			contribution: category.weight * category.score,
			applied: category.n > 0,
			evidence: [] as { key?: string; label?: string; value?: string }[],
		};
	});

	const why = decision.categories.map((category) => {
		const signal = SIGNALS.find((entry) => entry.key === category.id);
		const label = labelOfCategory(category.id);
		if (category.n === 0) return { tone: "off", text: fill(PHRASES.signalOff, { label }) };
		const tone = category.score >= 0.5 ? "agree" : "disagree";
		const template = tone === "agree" ? PHRASES.signal : PHRASES.signalDisagrees;
		return {
			tone,
			text: fill(template, {
				label,
				score: scoreText(category.score),
				weight: category.weight,
				what: signal?.what ?? "",
			}),
		};
	});

	const contributions = decision.categories.map((category) => ({
		label: labelOfCategory(category.id),
		contribution: category.weight * category.score,
	}));
	const total = contributions.reduce((sum, item) => sum + item.contribution, 0);
	const top = contributions.reduce(
		(best, item) => (item.contribution > best.contribution ? item : best),
		{ label: "", contribution: 0 },
	);
	const share = total > 0 ? Math.round((top.contribution / total) * 100) : 0;
	const headline = fill(PHRASES.headline, {
		confidence: scoreText(decision.score),
		top: top.label,
		share: `${share}%`,
	});

	return {
		confidence: decision.confidence,
		score: decision.score,
		tier: finding.severity,
		verdict: finding.kind,
		threshold: config.threshold,
		weights: Object.fromEntries(decision.categories.map((category) => [category.id, category.weight])),
		vetoes: [],
		members,
		signals,
		why,
		headline,
	};
};

interface DetailCategory {
	readonly id: string;
	readonly score: number;
	readonly n: number;
	readonly k: number;
	readonly weight: number;
}

/** One observation as its REASON: the names it compared and their share. */
const observationLine = (observation: Observation): string => {
	if (observation.state !== "match" && observation.state !== "mismatch") return "";
	const names = observationNamesOf(observation);

	return reasonOf(names.leftName, names.rightName, observation.state, observation.x);
};

/**
 * The CLI detail under the sentence: ONE line per category — its label, its
 * score and the reasons, ordered by the left line (`Methods  0.62  run↔run,
 * "file-read"↔"file"`). Nothing else: no counts, no weights, no paths.
 */
const detailOf = (categories: readonly DetailCategory[], observations: readonly Observation[]): string => {
	const lines: string[] = [];
	for (const category of categories) {
		const pairs = observations
			.filter((observation) => observation.category === category.id && (observation.state === "match" || observation.state === "mismatch"))
			.map((observation) => ({
				line: observation.a?.line ?? observation.b?.line ?? Number.MAX_SAFE_INTEGER,
				reason: observationLine(observation),
			}))
			.filter((entry) => entry.reason !== "")
			.sort((left, right) => left.line - right.line)
			.map((entry) => entry.reason);
		if (pairs.length === 0 && category.n === 0) continue;

		lines.push(`${categoryLabelOf(category.id)}  ${scoreText(category.score)}  ${pairs.length === 0 ? "—" : pairs.join(", ")}`);
	}

	return lines.length === 0 ? "" : `\n${lines.join("\n")}`;
};

const detailCategoriesOf = (
	decision: Decision | null,
	finding: EuFinding,
	config: EuConfig,
): readonly DetailCategory[] =>
	decision === null
		? EU_CATEGORIES.map((id) => ({
				id,
				score: finding.categories[id] ?? 0,
				n: 0,
				k: 0,
				weight: weightOf(config, id),
			}))
		: decision.categories.map((category) => ({
				id: category.id,
				score: category.score,
				n: category.n,
				k: category.k,
				weight: category.weight,
			}));

/** The pair's own category scores, one per category the pair scored. */
const categoryScoresOf = (decision: Decision | null): Readonly<Record<string, number>> =>
	decision === null ? {} : Object.fromEntries(decision.categories.map((category) => [category.id, category.score]));

/** The engine decision the pair page prints under the board. */
const engineDecisionOf = (decision: Decision): EngineDecisionDocument => ({
	similarity: decision.similarity,
	categories: decision.categories,
	mass: decision.mass,
	n: decision.n,
	k: decision.k,
	validity: decision.validity,
	volume: decision.volume,
	confidence: decision.confidence,
	score: decision.score,
	threshold: decision.threshold,
	match: decision.match,
});

/** The fallback engine decision when a pair carries no observations in this run. */
const legacyEngineDecisionOf = (finding: EuFinding, config: EuConfig): EngineDecisionDocument => ({
	similarity: 0,
	categories: EU_CATEGORIES.map((id) => ({
		id,
		weight: weightOf(config, id),
		score: 0,
		scoreWeightTotal: 0,
		mass: 0,
		n: 0,
		k: 0,
		confidence: 0,
		volume: 0,
		items: [],
	})),
	mass: 0,
	n: 0,
	k: 0,
	validity: 0,
	volume: 0,
	confidence: 0,
	score: finding.score,
	threshold: config.threshold,
	match: true,
});

/** The category terms as the finding's evidence list. */
const evidenceOf = (decision: Decision | null): readonly { key?: string; label?: string; value?: string }[] =>
	decision === null
		? []
		: decision.categories.map((category) => ({
				key: category.id,
				label: CATEGORY_LABEL[category.id] ?? category.id,
				value: scoreText(category.score),
			}));

/** One side of a pair, with the real lines of the file at their numbers. */
const sideOf = (rootDir: string, meta: RecordMeta) => {
	const span = spanLinesOf(rootDir, meta.fileKey, meta.lineStart, meta.lineEnd);

	return {
		name: meta.name,
		path: meta.fileKey,
		line: meta.lineStart,
		startLine: span?.startLine ?? meta.lineStart,
		endLine: span?.endLine ?? meta.lineEnd,
		lines: span === null ? [] : [...span.lines],
	};
};

/** The blob read for `(first, second)` holds its `a` under the first record it was
 *  written with; when the rows were keyed the other way round the two sides swap. */
const swapObservations = (observations: readonly Observation[]): readonly Observation[] =>
	observations.map((observation) => ({
		...observation,
		...(observation.a === undefined ? {} : { a: observation.b }),
		...(observation.b === undefined ? {} : { b: observation.a }),
	}));

/** The match of one pair under the CURRENT form hashes of both records (§3.2
 *  rule 2), from the fresh matches of this run first and the cache second; the
 *  cached row may be keyed the other way round around the two records, which
 *  returns the swapped flag. A `null` row on either hash is no match. */
const readPairMatch = (
	stream: ReportStream,
	freshMatches: ReadonlyMap<string, Uint8Array>,
	first: number,
	second: number,
	metaFirst: RecordMeta | null,
	metaSecond: RecordMeta | null,
): { readonly observations: readonly Observation[]; readonly swapped: boolean } | null => {
	const fresh = freshMatches.get(`${first}:${second}`) ?? freshMatches.get(`${second}:${first}`) ?? null;
	if (fresh !== null) {
		try {
			const decoded = decodeMatchBlob(fresh);
			return decoded === null ? null : { observations: decoded, swapped: false };
		} catch {
			return null;
		}
	}
	if (metaFirst === null || metaSecond === null) return null;
	const direct = stream.readCachedMatches(first, second, metaFirst.formHash, metaSecond.formHash);
	if (direct !== null) {
		const decoded = decodeMatchBlob(direct);
		return decoded === null ? null : { observations: decoded, swapped: false };
	}
	const reversed = stream.readCachedMatches(second, first, metaSecond.formHash, metaFirst.formHash);
	if (reversed === null) return null;
	const decoded = decodeMatchBlob(reversed);

	return decoded === null ? null : { observations: decoded, swapped: true };
};

/** Reads the observations of one pair as they belong to ITS two records: a fresh
 *  match of this run first, then the match cache; the blob is oriented to the
 *  pair, so `observation.a` always carries the FIRST record's side. */
const createObservationReader = (
	stream: ReportStream,
	freshMatches: ReadonlyMap<string, Uint8Array>,
): ((recordA: number, recordB: number) => readonly Observation[] | null) => {
	const cache = new Map<string, readonly Observation[] | null>();
	return (recordA, recordB) => {
		const key = `${recordA}:${recordB}`;
		if (cache.has(key)) return cache.get(key) ?? null;
		const metaFirst = stream.recordMeta(recordA);
		const metaSecond = stream.recordMeta(recordB);
		const match = readPairMatch(stream, freshMatches, recordA, recordB, metaFirst, metaSecond);
		if (match === null) {
			cache.set(key, null);
			return null;
		}
		const observations = match.swapped ? swapObservations(match.observations) : match.observations;
		cache.set(key, observations);
		return observations;
	};
};

/** The By-folder tree: every folder carries the counts of the kinds below it. */
interface FolderNode {
	path: string;
	name: string;
	depth: number;
	counts: Record<string, number>;
	findings: string[];
	children: FolderNode[];
}

/** One fresh folder node. */
const makeFolder = (dirPath: string, depth: number): FolderNode => ({
	path: dirPath,
	name: dirPath === "." ? "(root)" : (dirPath.split("/").pop() ?? dirPath),
	depth,
	counts: {
		duplicate: 0,
		group: 0,
		partial: 0,
		groupOfDuplicates: 0,
		duplicatedPart: 0,
		total: 0,
	},
	findings: [],
	children: [],
});

/** The counters a kind adds to one folder node. */
const bumpCounts = (node: FolderNode, kind: string): void => {
	if (kind === "groupOfDuplicates") node.counts["group"] = (node.counts["group"] ?? 0) + 1;
	if (kind === "duplicatedPart") node.counts["partial"] = (node.counts["partial"] ?? 0) + 1;
	node.counts[kind] = (node.counts[kind] ?? 0) + 1;
	node.counts["total"] = (node.counts["total"] ?? 0) + 1;
};

/** The By-folder tree over the listed findings (their local side path). */
const buildFolders = (rows: readonly ReportFinding[]): FolderNode => {
	const root = makeFolder(".", 0);
	for (const row of rows) {
		const dir = folderOf(row.left?.path ?? "");
		let node = root;
		bumpCounts(root, row.kind ?? "");
		if (dir !== ".") {
			for (const part of dir.split("/").filter((segment) => segment.length > 0)) {
				const childPath = node === root ? part : `${node.path}/${part}`;
				let child = node.children.find((entry) => entry.path === childPath);
				if (child === undefined) {
					child = makeFolder(childPath, node.depth + 1);
					node.children.push(child);
				}
				node = child;
				bumpCounts(node, row.kind ?? "");
			}
		}
		node.findings.push(row.id);
	}
	const sortTree = (node: FolderNode): void => {
		for (const child of node.children) sortTree(child);
		node.children.sort((left, right) => left.path.localeCompare(right.path));
	};
	sortTree(root);

	return root;
};

/** How many folders the tree holds (the root included). */
const folderCount = (node: FolderNode): number =>
	1 + node.children.reduce((sum, child) => sum + folderCount(child), 0);

/**
 * The diagnostics and the page document of the run: one message per finding. A
 * `duplicate` sits on the pair's record A; a `groupOfDuplicates` sits on the
 * class anchor and names every other member; a `duplicatedPart` sits on the
 * inner record's line (§6 item 11).
 */
const formatEuReport = (
	stream: ReportStream,
	findings: readonly EuFinding[],
	freshMatches: ReadonlyMap<string, Uint8Array>,
): FormatEuResult => {
	const config = stream.config;
	const diagnostics: DiagnosticReportItem[] = [];
	type CategorizedFinding = ReportFinding & { readonly category: string };
	const listed: CategorizedFinding[] = [];
	const pairs: ReportPair[] = [];
	const groups: ReportGroup[] = [];
	const decisions: Record<string, ReportEngineDecision> = {};
	const readObservations = createObservationReader(stream, freshMatches);
	const formCache = new Map<number, EuRecordForm | null>();
	const formOf = (recordId: number): EuRecordForm | null => {
		if (formCache.has(recordId)) return formCache.get(recordId) ?? null;
		let form: EuRecordForm | null = null;
		try {
			form = stream.readBlob<EuRecordForm>(recordId);
		} catch {
			form = null;
		}
		formCache.set(recordId, form);
		return form;
	};
	const decisionCache = new Map<string, Decision | null>();
	const decisionFor = (recordA: number, recordB: number): Decision | null => {
		const key = recordA <= recordB ? `${recordA}:${recordB}` : `${recordB}:${recordA}`;
		if (decisionCache.has(key)) return decisionCache.get(key) ?? null;
		const observations = readObservations(recordA, recordB);
		const result =
			observations === null ? null : decideEvidence(euScoringConfigFor(config, observations), observations);
		decisionCache.set(key, result);
		return result;
	};

	// The group id of a finding is the group's OWN document id, not the engine's
	// numeric class anchor: a class with one group row carries exactly that row's
	// id, and a class whose members never formed a group row (every one of its
	// pairs judged on its own) leaves the anchor unresolved and the finding
	// carries no group link — a link that resolves to nothing is never emitted.
	const groupIdsByAnchor = new Map<number, string>();
	for (const finding of findings) {
		if (finding.kind !== "groupOfDuplicates") continue;
		const anchorMeta = stream.recordMeta(finding.recordA);
		if (anchorMeta === null) continue;
		groupIdsByAnchor.set(finding.recordA, `groupOfDuplicates:${entityIdOf(anchorMeta)}`);
	}
	const groupIdOf = (finding: EuFinding): string | undefined => {
		if (finding.kind === "groupOfDuplicates") return undefined;
		if (finding.groupId === null) return undefined;
		return groupIdsByAnchor.get(finding.groupId);
	};

	const addPair = (
		finding: EuFinding,
		findingId: string,
		kind: string,
		messageId: SentenceMessageId,
		appMeta: RecordMeta,
		canonMeta: RecordMeta,
		recordA: number,
		recordB: number,
		options: PairBuildOptions = {},
	): AddedPair => {
		const leftMeta = options.pairLeftMeta ?? appMeta;
		const rightMeta = options.pairRightMeta ?? canonMeta;
		const leftRecord = options.pairLeftRecord ?? recordA;
		const rightRecord = options.pairRightRecord ?? recordB;
		const leftSide = sideOf(stream.rootDir, leftMeta);
		const rightSide = sideOf(stream.rootDir, rightMeta);
		const decision = decisionFor(recordA, recordB);
		const observations = readObservations(recordA, recordB) ?? [];
		const leftForm = formOf(leftRecord);
		const rightForm = formOf(rightRecord);
		const details = buildEuPairDetails({
			left: leftSide,
			right: rightSide,
			leftForm,
			rightForm,
			observations,
			categories: decision?.categories ?? [],
		});
		// A member pair carries its OWN numbers: the group's `message` never
		// describes it, so its sentence is built from its own verdict score and
		// category scores; a pair without a member sentence prints the sentence of
		// the finding.
		const sentenceFromOwn =
			options.message === undefined && options.memberOf !== undefined && options.ownScore !== undefined;
		const detail =
			options.message === undefined
				? detailOf(detailCategoriesOf(decision, finding, config), observations)
				: "";
		const data: Record<string, string | number> =
			options.message === undefined
				? {
						app: appMeta.name,
						canon: canonMeta.name,
						score: scoreText(
							!(options.ownScore === undefined) && options.memberOf !== undefined
								? options.ownScore
								: (options.score ?? finding.score),
						),
						categories: categoryTextOf(
							!(options.ownScore === undefined) && options.memberOf !== undefined
								? (options.ownCategories ?? {})
								: (options.categories ?? finding.categories),
						),
						detail: `${options.detailPrefix ?? ""}${detail}`,
					}
				: { message: options.message };
		// The page carries the pair's sentence; the CLI block carries the sentence
		// and its full `data` — the category lines are the reasons that scored it.
		const message =
			options.message ??
			(sentenceFromOwn
				? sentenceOf(messageId, {
						app: leftMeta.name,
						canon: rightMeta.name,
						score: scoreText(options.ownScore),
						categories: categoryTextOf(options.ownCategories ?? {}),
					})
				: sentenceOf(messageId, { ...data, detail: "" }));
		pairs.push({
			findingId,
			kind,
			...(options.title === undefined ? {} : { title: options.title }),
			...(options.memberOf === undefined ? {} : { memberOf: options.memberOf }),
			columns: [{ path: leftMeta.fileKey }, { path: rightMeta.fileKey }],
			left: leftSide,
			right: rightSide,
			links: details.links,
			analysis: details.analysis as EuAnalysisDocument,
			excluded: [],
			// The CLI block is what the terminal prints: the sentence and the
			// category lines of reasons. What affects the score is listed; nothing else.
			cli: options.message ?? sentenceOf(messageId, data),
		});
		return { decision, members: details.members, message, data };
	};

	for (const finding of findings) {
		const metaA = stream.recordMeta(finding.recordA);
		if (metaA === null) continue;
		const metaB = finding.recordB === null ? null : stream.recordMeta(finding.recordB);
		const memberMetas = finding.members
			.map((recordId) => ({ recordId, meta: stream.recordMeta(recordId) }))
			.filter((entry): entry is { recordId: number; meta: RecordMeta } => entry.meta !== null);

		const isGroup = finding.kind === "groupOfDuplicates";
		const isPart = finding.kind === "duplicatedPart";
		const kind = kindIdOf(finding.kind);
		const placeA = placeOf(metaA);
		const placeB = metaB === null ? null : placeOf(metaB);
		const severity = SEVERITY_TEXT.error;

		if (isGroup) {
			// A member's score is the engine's verdict on ITS OWN pair with the
			// anchor, when this run compared them; a member without its own
			// observations carries no score (undefined). A group finding is not
			// judged by the observations of another pair.
			const memberTexts: GroupMemberText[] = memberMetas.map((member) => {
				const own = decisionFor(finding.recordA, member.recordId);
				const ownObservations = readObservations(finding.recordA, member.recordId) ?? [];

				return {
					name: member.meta.name,
					fileKey: member.meta.fileKey,
					line: member.meta.lineStart,
					...(own === null ? {} : { score: own.score }),
					detail: own === null ? "" : detailOf(detailCategoriesOf(own, finding, config), ownObservations),
				};
			});
			const messageData: Record<string, string | number> = {
				connections: connectionsOf(metaA, memberTexts),
			};
			const message = sentenceOf("groupOfDuplicates", messageData);
			diagnostics.push(
				diagnosticAt(metaA.fileKey, metaA.lineStart, metaA.lineEnd, "groupOfDuplicates", messageData),
			);
			const id = `groupOfDuplicates:${entityIdOf(metaA)}`;
			// ONE pair per member: the group row's pair (`pairId`, the first member)
			// is filed under the group's id, every other member under its own pair
			// id, so the switcher opens that member's diff (`pairs.get(member.id)`)
			// and the group row opens the anchor. `memberOf` is the group's id on
			// every member pair; the group text itself lives ONLY on the group row.
			const memberEntries = memberMetas.map((member, index) => {
				const memberPairId = `duplicate:${entityIdOf(metaA)}=>${entityIdOf(member.meta)}`;
				const own = decisionFor(finding.recordA, member.recordId);
				const added = addPair(
					finding,
					index === 0 ? id : memberPairId,
					index === 0 ? kind : "duplicate",
					"duplicate",
					metaA,
					member.meta,
					finding.recordA,
					member.recordId,
					{
						memberOf: id,
						ownScore: own?.score,
						ownCategories: categoryScoresOf(own),
					},
				);
				const engine =
					added.decision === null ? legacyEngineDecisionOf(finding, config) : engineDecisionOf(added.decision);

				return { id: memberPairId, place: placeOf(member.meta), own, engine, added };
			});
			const firstEntry = memberEntries[0];
			const anchorDecision = decisionOf(
				firstEntry?.added.decision ?? null,
				finding,
				config,
				firstEntry?.added.members ?? {},
			);
			decisions[id] = firstEntry?.engine ?? legacyEngineDecisionOf(finding, config);
			const members: ReportFinding["members"] = memberEntries.map((member) => ({
				...member.place,
				id: member.id,
				findingId: member.id,
				kind: "duplicate",
				score: finding.score,
			}));

			listed.push({
				id,
				code: kind,
				kind,
				label: labelOf(kind),
				severity: finding.severity,
				severityLabel: severity.label,
				severityColor: severity.color,
				left: placeA,
				right: placeB ?? memberEntries[0]?.place ?? placeA,
				score: finding.score,
				clusterScore: finding.score,
				tier: finding.severity,
				message,
				decision: anchorDecision,
				evidence: evidenceOf(firstEntry?.added.decision ?? null),
				hasPair: true,
				pairId: id,
				groupId: id,
				members,
				clusterMembers: memberEntries.map((member) => ({
					...member.place,
					id: member.id,
					score: finding.score,
				})),
				pairs: memberEntries.length,
				category: finding.category,
			});

			const signal = SIGNALS.find((entry) => entry.key === finding.category);
			groups.push({
				id,
				name: metaA.name,
				label: `${metaA.name} (${memberMetas.length + 1} members)`,
				kind,
				count: memberMetas.length + 1,
				duplicates: memberMetas.length,
				maxScore: finding.score,
				minScore: finding.score,
				canonical: placeA,
				sign: signal?.short ?? (finding.category || null),
				findingIds: [id, ...memberMetas.map((member) => `duplicate:${entityIdOf(metaA)}=>${entityIdOf(member.meta)}`)],
				members,
			});
			continue;
		}

		if (metaB !== null && finding.recordB !== null) {
			const id = `${kind}:${entityIdOf(metaA)}=>${entityIdOf(metaB)}`;
			const partialOptions: PairBuildOptions = isPart
				? {
						pairLeftMeta: metaB,
						pairRightMeta: metaA,
						pairLeftRecord: finding.recordB,
						pairRightRecord: finding.recordA,
						detailPrefix: `\nouter ${metaB.fileKey}:${metaB.lineStart}–${metaB.lineEnd}\ninner ${metaA.fileKey}:${metaA.lineStart}–${metaA.lineEnd}`,
						title: `\`${metaA.name}\` is a block of \`${metaB.name}\``,
					}
				: {};
			const added = addPair(
				finding,
				id,
				kind,
				isPart ? "duplicatedPart" : "duplicate",
				metaA,
				metaB,
				finding.recordA,
				finding.recordB,
				partialOptions,
			);
			diagnostics.push(
				diagnosticAt(
					metaA.fileKey,
					metaA.lineStart,
					metaA.lineEnd,
					isPart ? "duplicatedPart" : "duplicate",
					added.data,
				),
			);
			const message = added.message;
			const engineDecision =
				added.decision === null ? legacyEngineDecisionOf(finding, config) : engineDecisionOf(added.decision);
			const decision = decisionOf(added.decision, finding, config, added.members);
			decisions[id] = engineDecision;
			listed.push({
				id,
				code: kind,
				kind,
				label: labelOf(kind),
				severity: finding.severity,
				severityLabel: severity.label,
				severityColor: severity.color,
				left: isPart ? placeOf(metaB) : placeA,
				right: isPart ? placeA : placeB,
				score: finding.score,
				tier: finding.severity,
				message,
				decision,
				evidence: evidenceOf(added.decision),
				hasPair: true,
				pairId: id,
				groupId: groupIdOf(finding),
				category: finding.category,
			});
			continue;
		}

		const messageData: Record<string, string | number> = {
			app: metaA.name,
			canon: metaB?.name ?? "",
			score: scoreText(finding.score),
			categories: categoryTextOf(finding.categories),
			detail: "",
		};
		diagnostics.push(
			diagnosticAt(metaA.fileKey, metaA.lineStart, metaA.lineEnd, "duplicate", messageData),
		);
	}

	const allRows: ReportFinding[] = [...listed].sort(
		(left, right) => (right.score ?? 0) - (left.score ?? 0),
	);
	const folders = buildFolders(listed);
	const kinds = PAGE_KINDS.map((kind) => ({
		...kind,
		count: listed.filter((row) => row.kind === kind.id).length,
	}));

	return {
		diagnostics,
		htmlPayload: {
			meta: {
				tool: pkg.name,
				version: pkg.version,
				repoRoot: stream.rootDir,
				repoName: path.basename(stream.rootDir),
				generatedAt: new Date().toISOString(),
				filesScanned: stream.indexedFileCount,
				entityCount: stream.recordCount,
				tabs: NAV,
			},
			stats: {
				findings: listed.length,
				pairs: pairs.length,
				groups: groups.length,
				folders: folderCount(folders),
			},
			kinds,
			signals: EU_CATEGORIES.map((id) => {
				const signal = SIGNALS.find((entry) => entry.key === id);

				return {
					key: id,
					label: CATEGORY_LABEL[id] ?? signal?.label ?? id,
					short: signal?.short,
					color: signal?.color,
					what: signal?.what,
				};
			}),
			findings: allRows,
			pairs,
			groups,
			folders,
			decisions,
			config: configOf(config),
		},
	};
};

export { detailOf, formatEuReport, scoreText, sentenceOf };
export type { FormatEuResult };
