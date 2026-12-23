"use strict";

// packages/entities-uniqueness/report/pairs.ts — the pair payload of the EU
// report: the semantic links and the per-category analysis built from the
// matcher observations and the two record forms.
//
// Every place comes from its observation (`a` / `b`); this module never
// searches the source text. One observation is one link.

import type { Observation, Place } from "@md-code/utils/evidence/scoring";
import type { CategoryScore } from "@md-code/utils/evidence/scoring";
import { splitWords } from "@md-code/utils/text";
import type { EuRecordForm } from "@md-code/entities-uniqueness/normalize/tap";
import type { ReportPair } from "@md-code/sections/report";
import { linkToneOf } from "@md-code/sections/report/tone";
import type { LinkTone } from "@md-code/sections/report/tone";
import { laneCaption } from "@md-code/sections/report/words";

import { EU_CATEGORIES } from "@md-code/entities-uniqueness/config/schema";

type PairLinks = NonNullable<ReportPair["links"]>;
type PairLink = PairLinks[string][number];
type LinkEnd = NonNullable<PairLink["left"]>;
type PairAnalysis = NonNullable<ReportPair["analysis"]>;

/** One side of a pair as the report reads it: the first line and the lines themselves. */
export interface SideSpan {
	readonly startLine: number;
	readonly lines: readonly string[];
}

type EuMember = EuRecordForm["members"][number];

interface PairedMember {
	readonly name: string;
	readonly left: EuMember;
	readonly right: EuMember;
}

/** One analysis row of one category. */
export interface EuAnalysisRow {
	readonly name: string;
	readonly left: unknown;
	readonly right: unknown;
	readonly shared: boolean;
	readonly same: boolean;
	readonly [key: string]: unknown;
}

/** The category analysis shape the EU document carries. */
export interface EuCategoryAnalysis {
	readonly rows: readonly EuAnalysisRow[];
	readonly sharedCount: number;
	readonly agreedCount: number;
	readonly leftCount: number;
	readonly rightCount: number;
	readonly score: number;
	readonly hasEvidence: boolean;
	readonly evidence: Readonly<Record<string, unknown>>;
	readonly [key: string]: unknown;
}

/** The signature analysis carries the name sites the legend reads. */
export interface EuSignatureAnalysis extends EuCategoryAnalysis {
	readonly matchingCount: number;
	readonly name: {
		readonly left: { readonly name: string; readonly tokens: readonly string[] };
		readonly right: { readonly name: string; readonly tokens: readonly string[] };
		readonly common: readonly string[];
		readonly score: number;
		readonly hasEvidence: boolean;
		readonly evidence: Readonly<Record<string, unknown>>;
	};
	readonly names: {
		readonly score: number;
		readonly common: readonly string[];
		readonly matched: readonly string[];
		readonly words: { readonly common: readonly string[] };
	};
}

export type EuAnalysisDocument = PairAnalysis & {
	readonly methods: EuCategoryAnalysis;
	readonly signature: EuSignatureAnalysis;
	readonly inheritance: EuCategoryAnalysis;
	readonly values: EuCategoryAnalysis;
	readonly [key: string]: unknown;
};

/** What the EU pair builder needs from one pair. */
export interface EuPairDetailsInput {
	readonly left: SideSpan;
	readonly right: SideSpan;
	readonly leftForm: EuRecordForm | null;
	readonly rightForm: EuRecordForm | null;
	readonly observations: readonly Observation[];
	readonly categories: readonly CategoryScore[];
}

/** What the pair builder answers for one pair. */
export interface EuPairDetails {
	readonly links: PairLinks;
	readonly analysis: EuAnalysisDocument;
	readonly members: Readonly<Record<string, readonly string[]>>;
}

/** One end from an observation place: report lines are 1-based, columns 0-based.
 *  The span is the one the matcher recorded — never a word looked up in the
 *  line. A span that crosses lines paints from its column to the line's end. */
const placeEndOf = (name: string, key: string, place: Place | undefined): LinkEnd | null => {
	if (place === undefined) return null;
	const multiLine = place.lineEnd !== undefined && place.lineEnd !== place.line;

	return {
		name,
		key,
		line: place.line + 1,
		...(place.column === undefined ? {} : { from: place.column }),
		...(place.columnEnd === undefined ? {} : { to: multiLine ? Number.MAX_SAFE_INTEGER : place.columnEnd }),
	};
};

/** The place of one analysis side from an observation place (1-based line,
 *  0-based span); `line: null` when the observation names no place. */
const analysisPlaceOf = (place: Place | undefined): { line: number | null; from?: number; to?: number } => {
	if (place === undefined) return { line: null };
	const multiLine = place.lineEnd !== undefined && place.lineEnd !== place.line;

	return {
		line: place.line + 1,
		...(place.column === undefined ? {} : { from: place.column }),
		...(place.columnEnd === undefined ? {} : { to: multiLine ? Number.MAX_SAFE_INTEGER : place.columnEnd }),
	};
};

/** The names an observation compared, read from `correlationKey` (§5.0): a `~`
 *  pair splits; one name fills both sides when both places exist, the one side
 *  that carries the element otherwise. Empty when the observation names nothing. */
export const observationNamesOf = (
	observation: Observation,
): { readonly leftName: string; readonly rightName: string; readonly x?: number } => {
	const key = observation.correlationKey ?? "";
	if (key === "") return { leftName: "", rightName: "" };
	const x = observation.x === undefined ? {} : { x: observation.x };
	const cut = key.indexOf("~");
	if (cut >= 0) {
		return { leftName: key.slice(0, cut), rightName: key.slice(cut + 1), ...x };
	}
	const hasA = observation.a !== undefined;
	const hasB = observation.b !== undefined;

	return {
		leftName: hasA || !hasB ? key : "",
		rightName: hasB || !hasA ? key : "",
		...x,
	};
};

interface ObservationNames {
	readonly leftName: string;
	readonly rightName: string;
	readonly x?: number;
}

const linkOf = (
	connectionId: string,
	label: string,
	tone: LinkTone,
	left: LinkEnd | null,
	right: LinkEnd | null,
	names: ObservationNames,
): PairLink => ({
	connectionId,
	label,
	tone,
	leftColumn: "0",
	rightColumn: "1",
	left,
	right,
	leftName: names.leftName,
	rightName: names.rightName,
	...(names.x === undefined ? {} : { x: names.x }),
});

const unique = (values: readonly string[]): string[] => [...new Set(values)];

const pairedMembersOf = (leftForm: EuRecordForm | null, rightForm: EuRecordForm | null): readonly PairedMember[] => {
	const leftByName = new Map((leftForm?.members ?? []).map((member) => [member.name, member]));
	const seen = new Set<string>();
	const out: PairedMember[] = [];
	for (const right of rightForm?.members ?? []) {
		if (seen.has(right.name)) continue;
		seen.add(right.name);
		const left = leftByName.get(right.name);
		if (left === undefined) continue;
		out.push({ name: right.name, left, right });
	}
	return out;
};

const memberWord = (kind: string | undefined): string => (kind === "method" ? "method" : "property");

/** Build the links, the analysis and the category member names of one EU pair. */
const buildEuPairDetails = (input: EuPairDetailsInput): EuPairDetails => {
	const { leftForm, rightForm, observations } = input;
	const links: Record<string, PairLink[]> = Object.fromEntries(EU_CATEGORIES.map((id) => [id, [] as PairLink[]]));
	const members: Record<string, string[]> = Object.fromEntries(EU_CATEGORIES.map((id) => [id, [] as string[]]));
	const matchedMembers: string[] = [];

	const leftMembersByName = new Map((leftForm?.members ?? []).map((member) => [member.name, member]));
	const rightMembersByName = new Map((rightForm?.members ?? []).map((member) => [member.name, member]));
	const paired = pairedMembersOf(leftForm, rightForm);
	const leftAncestors = unique([...(leftForm?.extends ?? []), ...(leftForm?.implements ?? [])]);
	const rightAncestors = unique([...(rightForm?.extends ?? []), ...(rightForm?.implements ?? [])]);

	const linkCounts = new Map<string, number>();
	const pushLink = (category: string, id: string, link: PairLink): void => {
		const count = (linkCounts.get(id) ?? 0) + 1;
		linkCounts.set(id, count);
		const uniqueId = count === 1 ? id : `${id}#${String(count)}`;
		const bucket = links[category];
		if (bucket !== undefined) bucket.push({ ...link, connectionId: uniqueId });
	};
	const shareOf = (observation: Observation): number | undefined =>
		observation.x !== undefined && observation.x > 0 && observation.x < 1 ? observation.x : undefined;
	const isScored = (observation: Observation): boolean =>
		observation.state === "match" || observation.state === "mismatch";
	const oneSidedOf = (observation: Observation): "same" | "differs" | "oneSided" =>
		observation.state === "match" ? "same" : observation.a === undefined || observation.b === undefined ? "oneSided" : "differs";

	// Methods / properties: one link per member observation, its ends its places.
	const methodObservationByName = new Map<string, Observation>();
	for (const observation of observations) {
		if (observation.category !== "methods" || observation.rule !== "member") continue;
		const names = observationNamesOf(observation);
		const name = names.leftName !== "" ? names.leftName : names.rightName;
		if (name !== "" && !methodObservationByName.has(name)) methodObservationByName.set(name, observation);
		if (!isScored(observation)) continue;
		if (names.leftName === "" && names.rightName === "") continue;
		if (observation.a === undefined && observation.b === undefined) continue;
		const leftMember = leftMembersByName.get(name);
		const rightMember = rightMembersByName.get(name);
		const word = memberWord(rightMember?.kind ?? leftMember?.kind);
		const leftEnd = placeEndOf(name === "" ? word : name, `member:${name}`, observation.a);
		const rightEnd = placeEndOf(name === "" ? word : name, `member:${name}`, observation.b);
		if (leftEnd === null && rightEnd === null) continue;
		const id = `same:methods:member:${name}`;
		pushLink(
			"methods",
			id,
			linkOf(
				id,
				laneCaption(word, name, name, oneSidedOf(observation)),
				linkToneOf(observation.state),
				leftEnd,
				rightEnd,
				names,
			),
		);
		if (observation.state === "match") members["methods"]?.push(name);
	}

	// Signature: the observed name, member types and return types.
	const leftName = leftForm?.name ?? "";
	const rightName = rightForm?.name ?? "";
	for (const observation of observations) {
		if (observation.category !== "signature") continue;
		if (!isScored(observation)) continue;
		const names = observationNamesOf(observation);
		if (names.leftName === "" && names.rightName === "") continue;
		if (observation.a === undefined && observation.b === undefined) continue;
		const rule = observation.rule;
		const word = rule === "name" ? "name" : rule === "memberType" ? "member type" : rule === "returnType" ? "return type" : rule;
		const leftText = names.leftName !== "" ? names.leftName : rule === "name" ? leftName : "";
		const rightText = names.rightName !== "" ? names.rightName : rule === "name" ? rightName : "";
		const leftEnd = placeEndOf(leftText === "" ? word : leftText, rule, observation.a);
		const rightEnd = placeEndOf(rightText === "" ? word : rightText, rule, observation.b);
		if (leftEnd === null && rightEnd === null) continue;
		const id = `same:signature:${rule}`;
		pushLink(
			"signature",
			id,
			linkOf(
				id,
				laneCaption(word, leftText, rightText, oneSidedOf(observation), shareOf(observation)),
				linkToneOf(observation.state),
				leftEnd,
				rightEnd,
				names,
			),
		);
	}
	for (const entry of paired) {
		if (entry.left.type === entry.right.type) matchedMembers.push(entry.name);
	}
	if (matchedMembers.length > 0) members["signature"] = unique(matchedMembers);
	else members["signature"] = paired.filter((entry) => entry.left.type === entry.right.type).map((entry) => entry.name);

	// Inheritance: one link per ancestor observation; the ancestor names its lane.
	for (const observation of observations) {
		if (observation.category !== "inheritance" || observation.rule !== "ancestor") continue;
		if (!isScored(observation)) continue;
		const names = observationNamesOf(observation);
		if (names.leftName === "" && names.rightName === "") continue;
		if (observation.a === undefined && observation.b === undefined) continue;
		const name = names.leftName !== "" ? names.leftName : names.rightName;
		const leftEnd = placeEndOf(name, name, observation.a);
		const rightEnd = placeEndOf(name, name, observation.b);
		if (leftEnd === null && rightEnd === null) continue;
		const id = `same:inheritance:${name}`;
		pushLink(
			"inheritance",
			id,
			linkOf(id, laneCaption("base", name, name, oneSidedOf(observation)), linkToneOf(observation.state), leftEnd, rightEnd, names),
		);
	}
	for (const name of leftAncestors) if (rightAncestors.includes(name)) members["inheritance"]?.push(name);

	// Values: one link per value observation; the member's line locates the end.
	const memberAtLine = (form: EuRecordForm | null, line: number | undefined): EuMember | undefined =>
		line === undefined ? undefined : (form?.members ?? []).find((member) => member.origin?.line === line);
	for (const observation of observations) {
		if (observation.category !== "values") continue;
		if (!isScored(observation)) continue;
		const names = observationNamesOf(observation);
		if (names.leftName === "" && names.rightName === "") continue;
		if (observation.a === undefined && observation.b === undefined) continue;
		const leftMember = memberAtLine(leftForm, observation.a?.line);
		const rightMember = memberAtLine(rightForm, observation.b?.line);
		const name = leftMember?.name ?? rightMember?.name ?? (names.leftName !== "" ? names.leftName : names.rightName);
		const memberName = name;
		const leftEnd = placeEndOf(name === "" ? observation.rule : name, `member:${memberName}`, observation.a);
		const rightEnd = placeEndOf(name === "" ? observation.rule : name, `member:${memberName}`, observation.b);
		if (leftEnd === null && rightEnd === null) continue;
		const shared = observation.a !== undefined && observation.b !== undefined;
		const leftText = names.leftName !== "" ? names.leftName : leftMember?.value === undefined ? "" : String(leftMember.value);
		const rightText = names.rightName !== "" ? names.rightName : rightMember?.value === undefined ? "" : String(rightMember.value);
		const word = shared ? "value" : `${memberWord(leftMember?.kind ?? rightMember?.kind)} value`;
		const id = `same:value:${memberName}`;
		pushLink(
			"values",
			id,
			linkOf(id, laneCaption(word, leftText, rightText, oneSidedOf(observation)), linkToneOf(observation.state), leftEnd, rightEnd, names),
		);
		if (observation.state === "match") members["values"]?.push(name);
	}

	const analysis = buildEuAnalysis(input, paired, leftAncestors, rightAncestors, methodObservationByName);

	// The ribbons of ONE pair paint top to bottom, so each category's links are
	// sorted by where they sit on the left side, then on the right (report-only:
	// the matcher, the decision-maker and the score never touch this order — it
	// only straightens the painting, and stays stable for equal places).
	// connectionIds keep the order the push gave them, so they stay stable.
	const NO_PLACE = Number.MAX_SAFE_INTEGER;
	const linkRow = (link: PairLink): number => link.left?.line ?? NO_PLACE;
	const linkColumn = (link: PairLink): number => link.right?.line ?? NO_PLACE;
	const orderedLinks: Record<string, PairLink[]> = { ...links };
	for (const category of EU_CATEGORIES) {
		const bucket = links[category];
		if (bucket === undefined) continue;
		orderedLinks[category] = [...bucket].sort((left, right) => linkRow(left) - linkRow(right) || linkColumn(left) - linkColumn(right));
	}

	return { links: orderedLinks, analysis, members: Object.fromEntries(EU_CATEGORIES.map((id) => [id, unique(members[id] ?? [])])) };
};

const categoryScoreOf = (categories: readonly CategoryScore[], id: string): CategoryScore | undefined =>
	categories.find((category) => category.id === id);

const analysisSummary = (
	categories: readonly CategoryScore[],
	id: string,
	rows: readonly EuAnalysisRow[],
	extraEvidence: Readonly<Record<string, unknown>> = {},
): EuCategoryAnalysis => {
	const category = categoryScoreOf(categories, id);
	return {
		rows,
		sharedCount: rows.filter((row) => row.shared).length,
		agreedCount: rows.filter((row) => row.same).length,
		leftCount: rows.filter((row) => row.left !== null && row.left !== false).length,
		rightCount: rows.filter((row) => row.right !== null && row.right !== false).length,
		score: category?.score ?? 0,
		hasEvidence: (category?.n ?? 0) > 0,
		evidence: {
			observations: category?.n ?? 0,
			matched: category?.k ?? 0,
			...extraEvidence,
		},
	};
};

const buildEuAnalysis = (
	input: EuPairDetailsInput,
	paired: readonly PairedMember[],
	leftAncestors: readonly string[],
	rightAncestors: readonly string[],
	methodObservationByName: ReadonlyMap<string, Observation>,
): EuAnalysisDocument => {
	const { leftForm, rightForm, categories } = input;

	const leftMembers = leftForm?.members ?? [];
	const rightMembers = rightForm?.members ?? [];
	const leftByName = new Map(leftMembers.map((member) => [member.name, member]));
	const rightByName = new Map(rightMembers.map((member) => [member.name, member]));
	const memberNames = unique([...leftMembers.map((member) => member.name), ...rightMembers.map((member) => member.name)]);
	const methodRows: EuAnalysisRow[] = memberNames.map((name) => {
		const leftMember = leftByName.get(name);
		const rightMember = rightByName.get(name);
		const observation = methodObservationByName.get(name);
		const shared = leftMember !== undefined && rightMember !== undefined;
		const same =
			shared &&
			leftMember.kind === rightMember.kind &&
			leftMember.type === rightMember.type &&
			leftMember.optional === rightMember.optional &&
			leftMember.readonly === rightMember.readonly;
		return {
			name,
			left: leftMember
				? {
						name: leftMember.name,
						kind: leftMember.kind,
						type: leftMember.type,
						optional: leftMember.optional,
						readonly: leftMember.readonly,
						...analysisPlaceOf(observation?.a),
					}
				: null,
			right: rightMember
				? {
						name: rightMember.name,
						kind: rightMember.kind,
						type: rightMember.type,
						optional: rightMember.optional,
						readonly: rightMember.readonly,
						...analysisPlaceOf(observation?.b),
					}
				: null,
			shared,
			same,
		};
	});

	const signatureRows: EuAnalysisRow[] = paired.map((entry) => ({
		name: entry.name,
		left: { name: entry.name, kind: entry.left.kind, type: entry.left.type, line: null },
		right: { name: entry.name, kind: entry.right.kind, type: entry.right.type, line: null },
		shared: true,
		same: entry.left.type === entry.right.type && entry.left.kind === entry.right.kind,
	}));
	const nameObservation = input.observations.find(
		(observation) => observation.category === "signature" && observation.rule === "name",
	);
	const leftName = leftForm?.name ?? "";
	const rightName = rightForm?.name ?? "";
	const leftTokens = splitWords(leftName).map((token) => token.toLowerCase());
	const rightTokens = splitWords(rightName).map((token) => token.toLowerCase());
	const rightTokenSet = new Set(rightTokens);
	const commonTokens = unique(leftTokens.filter((token) => rightTokenSet.has(token)));
	const nameScore = nameObservation?.x ?? 0;
	const signatureCategory = categoryScoreOf(categories, "signature");
	const signature: EuSignatureAnalysis = {
		...analysisSummary(categories, "signature", signatureRows, {
			levenshtein: nameScore,
			aTokens: leftTokens,
			bTokens: rightTokens,
			tokens: commonTokens,
		}),
		matchingCount: signatureRows.filter((row) => row.same).length,
		name: {
			left: { name: leftName, tokens: leftTokens },
			right: { name: rightName, tokens: rightTokens },
			common: commonTokens,
			score: nameScore,
			hasEvidence: nameObservation !== undefined,
			evidence: {
				observations: signatureCategory?.n ?? 0,
				levenshtein: nameScore,
				aTokens: leftTokens,
				bTokens: rightTokens,
			},
		},
		names: {
			score: nameScore,
			common: commonTokens,
			matched: commonTokens,
			words: { common: commonTokens },
		},
	};

	const sharedAncestors = leftAncestors.filter((ancestor) => rightAncestors.includes(ancestor));
	const inheritanceRows: EuAnalysisRow[] = unique([...leftAncestors, ...rightAncestors]).map((name) => {
		const inLeft = leftAncestors.includes(name);
		const inRight = rightAncestors.includes(name);
		return { name, left: inLeft, right: inRight, shared: inLeft && inRight, same: inLeft && inRight };
	});
	const inheritance: EuCategoryAnalysis = {
		...analysisSummary(categories, "inheritance", inheritanceRows, {
			aHeritage: leftAncestors,
			bHeritage: rightAncestors,
			shared: sharedAncestors,
			alias: null,
		}),
		left: leftAncestors,
		right: rightAncestors,
		shared: sharedAncestors,
		alias: null,
	};

	const valueRows: EuAnalysisRow[] = [];
	const seenValues = new Set<string>();
	for (const member of leftMembers) {
		if (member.value === undefined) continue;
		seenValues.add(member.name);
		const other = rightByName.get(member.name);
		const hasRight = other !== undefined && other.value !== undefined;
		valueRows.push({
			name: member.name,
			left: { text: String(member.value) },
			right: hasRight ? { text: String(other.value) } : null,
			shared: hasRight,
			same: hasRight && member.value === other.value,
		});
	}
	for (const member of rightMembers) {
		if (member.value === undefined || seenValues.has(member.name)) continue;
		valueRows.push({
			name: member.name,
			left: null,
			right: { text: String(member.value) },
			shared: false,
			same: false,
		});
	}

	return {
		methods: analysisSummary(categories, "methods", methodRows, {
			aCount: leftMembers.length,
			bCount: rightMembers.length,
		}),
		signature,
		inheritance,
		values: analysisSummary(categories, "values", valueRows, {
			form: null,
			aCount: valueRows.filter((row) => row.left !== null).length,
			bCount: valueRows.filter((row) => row.right !== null).length,
		}),
	};
};

export { buildEuPairDetails };
