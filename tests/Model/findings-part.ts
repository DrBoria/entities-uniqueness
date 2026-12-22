// The partial kind model: the rows of the Findings tab whose kind badge is partial.

import type { ReportRobot, RobotFindingRow } from "@md-code/utils/testing";

import { readFindings } from "./findings";

/** The partial rows of a Findings reading. */
export const partRows = (rows: readonly RobotFindingRow[]): readonly RobotFindingRow[] =>
	rows.filter((row) => row.kind === "duplicatedPart");

/** Read the partial rows of the Findings tab. */
export const readPartRows = async (robot: ReportRobot): Promise<readonly RobotFindingRow[]> =>
	partRows(await readFindings(robot));
