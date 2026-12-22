// The Findings tab model: every row the page draws for the EU run.

import type { ReportRobot, RobotFindingRow } from "@md-code/utils/testing";

/** One place as the page prints it: a name at a file line. */
export interface FindingPlace {
	readonly name: string;
	readonly path: string;
	readonly line: number;
}

/** Parse one page place cell (`name` on the first line, `path:line` on the last), or `null`. */
export const readPlace = (text: string): FindingPlace | null => {
	const lines = text
		.trim()
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
	if (lines.length === 0) return null;
	const match = /^(.+):(\d+)$/.exec(lines[lines.length - 1] ?? "");
	if (match === null) return null;

	return { name: lines[0] ?? "", path: match[1] ?? "", line: Number(match[2]) };
};

/** The two places one finding row states: its left cell and its right cell. */
export const readRowPlaces = (row: RobotFindingRow): { readonly a: FindingPlace | null; readonly b: FindingPlace | null } => ({
	a: readPlace(row.cellA),
	b: readPlace(row.cellB),
});

/** Open the Findings tab and read every row. */
export const readFindings = async (robot: ReportRobot): Promise<readonly RobotFindingRow[]> => {
	await robot.openTab("findings");
	return robot.findings.rows();
};

