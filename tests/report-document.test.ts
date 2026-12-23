// The EU report document as a black box of the D-task: a small fixture run
// through `formatEuReport` with a stub stream, then the payload is held against
// the three rules of the brief — the page document carries no ready prose, the
// sentence of a finding lies at most twice, and every signal carries numbers.

import { describe, expect, it } from "vitest";
import fs from "node:fs";

import { encodeMatchBlob } from "@md-code/utils/match/blob";
import type { Observation } from "@md-code/utils/evidence/scoring";
import type { ReportDecision, ReportFinding, ReportPair } from "@md-code/sections/report";
import { EU_DEFAULT_CONFIG, EU_DEFAULT_POLICY } from "@md-code/entities-uniqueness/config/schema";
import type { EuConfig } from "@md-code/entities-uniqueness/config/schema";
import { formatEuReport } from "@md-code/entities-uniqueness/report/format";
import type { EuFinding } from "@md-code/entities-uniqueness/decision-maker/decide";
import type { EuRecordForm } from "@md-code/entities-uniqueness/normalize/tap";

/** A stub record: one name, one file, one span. */
const metaOf = (recordId: number, name: string, fileKey: string, lineStart: number, lineEnd: number) => ({
	fileId: recordId,
	fileKey,
	parentRecordId: null,
	formHash: 1n,
	name,
	lineStart,
	lineEnd,
});

/** A place fixture carries (§5.0): both sides of a match, the one side of a mismatch. */
const PLACE_A = { line: 1, column: 0 };
const PLACE_B = { line: 1, column: 1 };

/** The observations a fixture pair carries: one category, all matching, each with its place. */
const observationsOf = (rule: string): readonly Observation[] => [
	{ category: "methods", rule, state: "match", x: 1, a: PLACE_A, b: PLACE_B },
];

const config = (): EuConfig => ({ ...EU_DEFAULT_POLICY, ...EU_DEFAULT_CONFIG });

/** A word label is a reference word (`name`, `property`, `member type`) or the
 * reference word followed by a share ` · N%`. The word part is lowercase letters,
 * spaces and hyphens; the optional share is digits and a percent sign. */
const isWordCaption = (label: string): boolean => {
	const parts = label.split(" · ");
	if (parts.length === 0 || parts.length > 2) return false;
	const word = parts[0] ?? "";
	if (word.length === 0) return false;
	const first = word.charCodeAt(0);
	if (first < 97 || first > 122) return false;
	for (let index = 0; index < word.length; index += 1) {
		const code = word.charCodeAt(index);
		const isLower = code >= 97 && code <= 122;
		const isSpace = code === 32;
		const isDash = code === 45;
		if (!isLower && !isSpace && !isDash) return false;
	}
	if (parts.length === 2) {
		const share = parts[1] ?? "";
		if (share.length < 2 || share.charCodeAt(share.length - 1) !== 37) return false;
		for (let index = 0; index < share.length - 1; index += 1) {
			const code = share.charCodeAt(index);
			if (code < 48 || code > 57) return false;
		}
	}

	return true;
};

/** Run one duplicate finding through the EU report seam with a stub stream. */
const runDuplicate = () => {
	const appMeta = metaOf(1, "App", "src/app/Widget", 10, 20);
	const canonMeta = metaOf(2, "Canon", "src/canon/Panel", 30, 40);
	const observations = observationsOf("method_names");
	const stream = {
		rootDir: "/repo",
		indexedFileCount: 2,
		recordCount: 2,
		recordMeta: (id: number) => (id === 1 ? appMeta : id === 2 ? canonMeta : null),
		config: config(),
		readBlob: () => null,
		readCachedMatches: () => encodeMatchBlob(observations),
	};
	const finding: EuFinding = {
		kind: "duplicate",
		recordA: 1,
		recordB: 2,
		score: 0.62,
		tier: 2,
		severity: "error",
		category: "methods",
		groupId: null,
		members: [],
		verdict: { duplicate: true, score: 0.62 },
		categories: { methods: 0.62 },
		metaBlob: new Uint8Array(0),
	};
	const fresh = new Map<string, Uint8Array>([["1:2", encodeMatchBlob(observations)]]);

	return formatEuReport(stream, [finding], fresh);
};

/** Run ONE group finding of three members through the EU report seam. */
const runGroup = () => {
	const metas = {
		1: metaOf(1, "Anchor", "src/app/Widget", 10, 20),
		2: metaOf(2, "One", "src/app/CopyOne", 30, 40),
		3: metaOf(3, "Two", "src/app/CopyTwo", 50, 60),
		4: metaOf(4, "Three", "src/app/CopyThree", 70, 80),
	};
	const observations = observationsOf("method_names");
	const stream = {
		rootDir: "/repo",
		indexedFileCount: 4,
		recordCount: 4,
		recordMeta: (id: number) => metas[id as keyof typeof metas] ?? null,
		config: config(),
		readBlob: () => null,
		readCachedMatches: () => encodeMatchBlob(observations),
	};
	const finding: EuFinding = {
		kind: "groupOfDuplicates",
		recordA: 1,
		recordB: null,
		score: 0.62,
		tier: 2,
		severity: "error",
		category: "methods",
		groupId: null,
		members: [2, 3, 4],
		verdict: { duplicate: true, score: 0.62 },
		categories: { methods: 0.62 },
		metaBlob: new Uint8Array(0),
	};
	const fresh = new Map<string, Uint8Array>([
		["1:2", encodeMatchBlob(observations)],
		["1:3", encodeMatchBlob(observations)],
		["1:4", encodeMatchBlob(observations)],
	]);

	return formatEuReport(stream, [finding], fresh);
};

describe("entities-uniqueness report document (D)", () => {
	it("holds no ready prose in the pair and the finding", () => {
		const { htmlPayload } = runDuplicate();
		const pair = htmlPayload.pairs[0] as ReportPair | undefined;
		const finding = htmlPayload.findings[0] as ReportFinding | undefined;

		expect(pair, "the run carries one pair").toBeDefined();
		expect(finding, "the run carries one finding").toBeDefined();
		if (pair === undefined || finding === undefined) return;

		const cliText = pair.cli ?? "";
		expect(cliText).not.toContain("places  ");
		expect(cliText).not.toContain("n/k ");
		expect(finding.message ?? "").not.toContain("places  ");
		expect(finding.message ?? "").not.toContain("n/k ");
	});

	it("holds the sentence of the finding at most twice", () => {
		const { htmlPayload } = runDuplicate();
		const finding = htmlPayload.findings[0] as ReportFinding | undefined;
		if (finding === undefined) return;

		const sentence = finding.message ?? "";
		expect(sentence, "the finding states a sentence").not.toBe("");
		const text = JSON.stringify(finding);
		let count = 0;
		let from = text.indexOf(sentence);
		while (from !== -1) {
			count += 1;
			from = text.indexOf(sentence, from + sentence.length);
		}
		expect(count, "the sentence lies at most twice").toBeLessThanOrEqual(2);
	});

	it("gives every signal numeric score, n, weight and contribution", () => {
		const { htmlPayload } = runDuplicate();
		const finding = htmlPayload.findings[0] as ReportFinding | undefined;
		const decision = finding?.decision as ReportDecision | undefined;

		expect(decision, "the finding carries a decision").toBeDefined();
		if (decision === undefined) return;
		expect(decision.signals?.length ?? 0).toBeGreaterThan(0);
		for (const signal of decision.signals ?? []) {
			expect(typeof signal.score).toBe("number");
			expect(typeof signal.n).toBe("number");
			expect(typeof signal.weight).toBe("number");
			expect(typeof signal.contribution).toBe("number");
			expect(Number.isFinite(signal.score)).toBe(true);
			expect(Number.isFinite(signal.n)).toBe(true);
			expect(Number.isFinite(signal.weight)).toBe(true);
			expect(Number.isFinite(signal.contribution)).toBe(true);
		}
	});

	it("turns a group of three members into ONE finding row", () => {
		const { htmlPayload } = runGroup();
		const groupRows = htmlPayload.findings.filter((finding) => finding.kind === "groupOfDuplicates");
		const memberPairs = htmlPayload.pairs.filter((pair) => pair.memberOf !== undefined);

		expect(groupRows, "one group row, not one row per member").toHaveLength(1);
		expect(htmlPayload.findings.length, "the rows are the findings of the stats").toBe(
			htmlPayload.stats.findings,
		);
		const groupRow = groupRows[0];
		expect(groupRow, "the group row carries the group id").toBeDefined();
		if (groupRow === undefined) return;
		expect(String(groupRow.id)).toMatch(/^groupOfDuplicates:/);
		expect(groupRow.message ?? "", "the group row carries the group message").toContain(
			"Group of duplicates",
		);

		expect(memberPairs, "one pair per member, each naming the group").toHaveLength(3);
		for (const pair of memberPairs) {
			expect(pair.memberOf, "every member pair names the group").toBe(groupRow.groupId);
			const cli = pair.cli ?? "";
			expect(cli.length, "the member pair states its own short sentence").toBeLessThan(400);
			expect(cli).not.toContain("Group of duplicates");
			expect(cli).not.toContain("\n  ");
		}

		const message = groupRow.message ?? "";
		let count = 0;
		let from = JSON.stringify(htmlPayload.findings).indexOf(message);
		while (from !== -1) {
			count += 1;
			from = JSON.stringify(htmlPayload.findings).indexOf(message, from + message.length);
		}
		expect(count, "the group message lies at most twice in the rows").toBeLessThanOrEqual(2);
	});

	it("labels a comparison with what it compared, both values and the state", () => {
		fs.mkdirSync(".scratch/caption-fixture", { recursive: true });
		const leftFile = ".scratch/caption-fixture/a.ts";
		const rightFile = ".scratch/caption-fixture/b.ts";
		fs.writeFileSync(leftFile, "interface PromoBox { label: string; }\n");
		fs.writeFileSync(rightFile, "interface PromoPanel { label: string; }\n");

		try {
			const appMeta = metaOf(1, "PromoBox", leftFile, 1, 1);
			const canonMeta = metaOf(2, "PromoPanel", rightFile, 1, 1);
			const observations: readonly Observation[] = [
				{
					category: "methods",
					rule: "member",
					state: "match",
					x: 1,
					correlationKey: "member:label",
					a: { line: 0, column: 21 },
					b: { line: 0, column: 24 },
				},
				{ category: "signature", rule: "name", state: "mismatch", x: 0.1, correlationKey: "PromoBox~PromoPanel", a: PLACE_A, b: { line: 1, column: 0 } },
				{
					category: "signature",
					rule: "memberType",
					state: "match",
					x: 1,
					correlationKey: "type:string",
					a: { line: 0, column: 28 },
					b: { line: 0, column: 31 },
				},
			];
			const formOf = (name: string): EuRecordForm => ({
				localKey: name,
				name,
				lineStart: 1,
				lineEnd: 1,
				lines: { start: 1, end: 1 },
				kindCode: 264,
				entityKind: "interface",
				members: [{ kind: "property", name: "label", optional: false, readonly: false, type: "string" }],
				extends: [],
				implements: [],
			});
			const stream = {
				rootDir: process.cwd(),
				indexedFileCount: 2,
				recordCount: 2,
				recordMeta: (id: number) => (id === 1 ? appMeta : id === 2 ? canonMeta : null),
				config: config(),
				readBlob: (id: number) => formOf(id === 1 ? "PromoBox" : "PromoPanel"),
				readCachedMatches: () => encodeMatchBlob(observations),
			};
			const finding: EuFinding = {
				kind: "duplicate",
				recordA: 1,
				recordB: 2,
				score: 0.62,
				tier: 2,
				severity: "error",
				category: "signature",
				groupId: null,
				members: [],
				verdict: { duplicate: true, score: 0.62 },
				categories: { signature: 0.62 },
				metaBlob: new Uint8Array(0),
			};
			const fresh = new Map<string, Uint8Array>([["1:2", encodeMatchBlob(observations)]]);
			const { htmlPayload } = formatEuReport(stream, [finding], fresh);
			const pair = htmlPayload.pairs[0] as ReportPair | undefined;
			const labels = Object.values(pair?.links ?? {}).flat().map((link) => link.label ?? "");

			// Every ribbon carries its WORD: the member observation → `property`,
			// the name observation → `name` with its share, the memberType
			// observation → `member type`. Links are sorted by left line, then
			// right line: memberType (column 28) comes before name (column 24);
			// members bucket stays first.
			expect(labels, "the pair carries the name, the member and the type links").toEqual([
				expect.stringMatching(/^property$/),
				expect.stringMatching(/^member type$/),
				expect.stringMatching(/^name · \d+%$/),
			]);
			for (const label of labels) {
				expect(label, "no label carries an arrow").not.toContain("↔");
				expect(label, "no label prints the compared values").not.toContain("PromoBox");
				expect(label, "no label prints a state word").not.toBe("same");
				expect(label, "no label prints a state word").not.toBe("differs");
				expect(isWordCaption(label), "is a word (or a word with a share)").toBe(true);
			}
		} finally {
			fs.rmSync(".scratch/caption-fixture", { recursive: true, force: true });
		}
	});
});
