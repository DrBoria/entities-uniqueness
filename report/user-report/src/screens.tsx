import { Stack } from "@md-code/components/stack";
import {
	FRAME_WORDS,
	FindingsTable,
	FolderBrowser,
	Meta,
	PairBrowser,
	SummaryBoard,
	VerdictPanel,
	buildHref,
	pairDecisionOf,
	type ReportData,
} from "@md-code/sections/report";
import React from "react";

import { EXCLUDED_USAGE } from "@md-code/entities-uniqueness/constants";

import { CLI_NOTE, defaultMode, engine, signatureNote } from "./engines";
import { MODES, NOUN, comparedNote, memberWord, statsOf, statusOf } from "./vocabulary";

export interface ReportScreenProps {
	/** The open tab: `summary`, `folders`, `findings` or `pair`. */
	tab: string;
	/** The tab's query parameters: `folder`, `id`. */
	params: Readonly<Record<string, string>>;
	data: ReportData;
}

/**
 * The shared declarations the open pair was compared WITHOUT. A group row points
 * at its representative member's pair, exactly as `pairDecisionOf` does.
 */
const excludedOf = (data: ReportData, id: string | undefined): readonly string[] => {
	if (id === undefined) return [];
	const row = data.findings.find((finding) => finding.id === id);
	const pairId = row?.pairId ?? id;
	const pair = data.pairs.find((entry) => entry.findingId === pairId);
	const value = pair?.excluded;

	return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
};

/** Which of the four screens the route names, drawn with this report's words. */
export const ReportScreen = ({ tab, params, data }: ReportScreenProps) => {
	switch (tab) {
		case "folders":
			return (
				<FolderBrowser
					data={data}
					params={params}
					statusOf={statusOf}
					modes={MODES}
					engine={engine}
					cliNote={CLI_NOTE}
					defaultMode={defaultMode}
					signatureNote={signatureNote}
				/>
			);
		case "findings":
			return (
				<FindingsTable
					data={data}
					statusOf={statusOf}
					kinds={data.kinds}
					localLabel={`Local ${NOUN}`}
					canonicalLabel={`Canonical ${NOUN}`}
					note={<>of {data.stats.findings} · click a row for the diff and the full decision</>}
				/>
			);
		case "pair":
			return (
				<Stack as="div">
					<PairBrowser
						data={data}
						selected={params.id}
						modes={MODES}
						statusOf={statusOf}
						hrefOf={(id) => buildHref("pair", { id })}
						engine={engine}
						cliNote={CLI_NOTE}
						defaultMode={defaultMode}
						signatureNote={signatureNote}
						localLabel={`Local ${NOUN}`}
						canonicalLabel={`Canonical ${NOUN}`}
						membersLabel={FRAME_WORDS.otherMembers}
					/>
					<VerdictPanel config={data.config} decision={pairDecisionOf(data, params.id)} />
					{excludedOf(data, params.id).length > 0 && (
						<Meta>{EXCLUDED_USAGE.Page + excludedOf(data, params.id).join(", ")}</Meta>
					)}
				</Stack>
			);
		default:
			return (
				<Stack as="div">
					<SummaryBoard
						data={data}
						statusOf={statusOf}
						stats={statsOf(data)}
						note={comparedNote(data.meta)}
						memberWord={memberWord}
					/>
				</Stack>
			);
	}
};
