import { generatePath } from "react-router";

import { DevPaths } from "@app/Paths";

export const MIGRATION_TAB = "migration";
export const MIGRATION_TAB_SEARCH = `?tab=${MIGRATION_TAB}`;

export const applicationDetailsPath = (applicationId: number) =>
  generatePath(DevPaths.applicationDetails, {
    applicationId: String(applicationId),
  });

export const applicationSkillsPath = (applicationId: number) =>
  `${applicationDetailsPath(applicationId)}?tab=skills`;
