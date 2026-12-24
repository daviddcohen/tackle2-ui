import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, FormGroup } from "@patternfly/react-core";

import { ApplicationPlanSelect } from "./run-plan-selects";
import { runRowPresentation, runRowReason } from "./run-row-status";
import { RunRow, runRowDisplay } from "./run-rows";
import { RunMigrationPlanState } from "./use-run-migration-plan";

/** What the label beside its name says of an application in the table. */
const StatusAlert: React.FC<{ row: RunRow }> = ({ row }) => {
  const { t } = useTranslation();
  const display = runRowDisplay(row);
  // The target branch field says itself that the branch is the source branch.
  if (display == null || row.isOnSourceBranch) return null;
  // "Blocked" and "Not configured" have grey labels. "Not configured" is no
  // warning: the application only needs a plan.
  const { labelKey, status = display === "blocked" ? "warning" : "info" } =
    runRowPresentation(display, true);
  return (
    <Alert
      isInline
      isLiveRegion
      variant={status}
      component="h2"
      title={t(labelKey)}
    >
      {runRowReason(row, t)}
    </Alert>
  );
};

/** The first step's migration plan for one application. */
export const RunOneApplicationPlan: React.FC<{
  state: RunMigrationPlanState;
}> = ({ state }) => {
  const { t } = useTranslation();
  const row: RunRow | undefined = state.rows[0];
  // The application was deleted.
  if (row == null) return null;
  return (
    <>
      <StatusAlert row={row} />
      <FormGroup
        label={t("agentic.entity.migrationPlan")}
        fieldId="run-migration-plan-plan-toggle"
        isRequired
      >
        <ApplicationPlanSelect row={row} state={state} />
      </FormGroup>
    </>
  );
};
