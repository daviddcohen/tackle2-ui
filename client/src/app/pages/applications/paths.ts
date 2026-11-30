import { generatePath } from "react-router-dom";

import { DevPaths } from "@app/Paths";

/** Tab key of the Migration tab on the application detail page. */
export const MIGRATION_TAB = "migration";
export const MIGRATION_TAB_SEARCH = `?tab=${MIGRATION_TAB}`;

export const applicationDetailsPath = (applicationId: number) =>
  generatePath(DevPaths.applicationDetails, {
    applicationId: String(applicationId),
  });

/** An application's Skills tab, where its own skills are attached. */
export const applicationSkillsPath = (applicationId: number) =>
  `${applicationDetailsPath(applicationId)}?tab=skills`;
