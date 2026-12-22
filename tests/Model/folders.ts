// The By-folder tab model: the folder rows the page shows for the EU run.

import type { ReportRobot, RobotFolder } from "@md-code/utils/testing";

/** Open the By-folder tab and read its folder rows. */
export const readFolders = async (robot: ReportRobot): Promise<readonly RobotFolder[]> => {
	await robot.openTab("folders");
	return robot.folders();
};
