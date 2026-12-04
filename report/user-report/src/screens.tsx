import {
	FindingsTable,
	FolderBrowser,
	PairBrowser,
	SummaryBoard,
	buildHref,
	type ReportData,
} from "@md-code/sections/report";
import { Stack } from "@md-code/components/stack";
import { PAGE_KIND_LIST } from "@md-code/entities-uniqueness/constants";
import React from "react";

import { CLI_NOTE, defaultMode, engine, percentOf, signatureNote } from "./engines";
import { MODES, PAGE_KIND_TILES, comparedNote, statsOf, statusOf, verdictNote } from "./vocabulary";

export interface ReportScreenProps {
	/** The open tab: `summary`, `folders`, `findings` or `pair`. */
	tab: string;
	/** The tab's query parameters: `folder`, `id`. */
	params: Readonly<Record<string, string>>;
	data: ReportData;
}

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
					percentOf={percentOf}
				/>
			);
		case "findings":
			return (
				<FindingsTable
					data={data}
					statusOf={statusOf}
					kinds={PAGE_KIND_LIST}
					localLabel="Local util"
					note={<>of {data.findings.length} · click a row for the diff and the full decision</>}
				/>
			);
		case "pair":
			return (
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
					percentOf={percentOf}
				/>
			);
		default:
			return (
				<Stack as="div">
					<SummaryBoard
						data={data}
						statusOf={statusOf}
						stats={statsOf(data)}
						tiles={PAGE_KIND_TILES}
						note={comparedNote(data.meta)}
						thresholds={verdictNote(data)}
						memberWord="util(s)"
					/>
				</Stack>
			);
	}
};
