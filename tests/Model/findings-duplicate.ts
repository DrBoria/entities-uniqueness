// The duplicate kind model: the rows of the Findings tab whose kind badge is duplicate.

import type { ReportRobot, RobotFindingRow } from "@md-code/utils/testing";

import { readFindings } from "./findings";

/** The duplicate rows of a Findings reading. */
export const duplicateRows = (rows: readonly RobotFindingRow[]): readonly RobotFindingRow[] =>
	rows.filter((row) => row.kind === "duplicate");

/** Read the duplicate rows of the Findings tab. */
export const readDuplicateRows = async (robot: ReportRobot): Promise<readonly RobotFindingRow[]> =>
	duplicateRows(await readFindings(robot));
