// The group kind model: the rows of the Findings tab whose kind badge is group.

import type { ReportRobot, RobotFindingRow, RobotMember } from "@md-code/utils/testing";

import { readFindings } from "./findings";

/** The group rows of a Findings reading. */
export const groupRows = (rows: readonly RobotFindingRow[]): readonly RobotFindingRow[] =>
	rows.filter((row) => row.kind === "groupOfDuplicates" && row.id.startsWith("groupOfDuplicates:"));

/** Read the group rows of the Findings tab. */
export const readGroupRows = async (robot: ReportRobot): Promise<readonly RobotFindingRow[]> =>
	groupRows(await readFindings(robot));

/** The members the open group switcher offers, as place ids and printed places. */
export const readGroupMembers = async (robot: ReportRobot): Promise<readonly RobotMember[]> => robot.groups.members();
