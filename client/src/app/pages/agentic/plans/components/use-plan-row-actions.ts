import { useTranslation } from "react-i18next";
import { IAction } from "@patternfly/react-table";

import { HubRef, MigrationPlan, PreflightFixedPlan } from "@app/agentic";
import {
  deleteActionProps,
  disabledActionProps,
  managedActionProps,
} from "@app/components/action-props";

import { getPlanDeleteBlocker } from "./plan-delete";
import {
  getRunBlocker,
  preflightPlanOf,
  runApplicationsOf,
} from "./plan-run-blocker";

/** Page-unique id of a row menu item, so its disabled reason shows on focus. */
const rowActionId = (plan: MigrationPlan, action: string) =>
  `migration-plans-table-row-${plan.id}-${action}`;

export interface PlanRowActionsOptions {
  /** The plan write scope: Edit and Delete. */
  canManagePlans: boolean;
  /** The launcher's `open`; undefined without the run scope: no Run. */
  openRun?: (applications: HubRef[], plan: PreflightFixedPlan) => void;
  onEdit: (plan: MigrationPlan) => void;
  onDelete: (plan: MigrationPlan) => void;
}

/**
 * The plans list row menu: Edit, Run migration plan, a separator and
 * Delete, each only with its scope. The kebab's `rowActionsFocusProps`
 * bring focus back to it when the modal an item opens closes.
 */
export const usePlanRowActions = ({
  canManagePlans,
  openRun,
  onEdit,
  onDelete,
}: PlanRowActionsOptions) => {
  const { t } = useTranslation();
  return (plan: MigrationPlan): IAction[] => [
    ...(canManagePlans
      ? [
          {
            title: t("actions.edit"),
            onClick: () => onEdit(plan),
            ...managedActionProps(
              plan.operatorManaged,
              t("agentic.common.managedByKonveyor"),
              undefined,
              rowActionId(plan, "edit")
            ),
          },
        ]
      : []),
    ...(openRun != null
      ? [
          {
            title: t("agentic.execution.startMigration"),
            onClick: () =>
              openRun(runApplicationsOf(plan), preflightPlanOf(plan)),
            ...disabledActionProps(
              getRunBlocker(plan, canManagePlans, t),
              "left",
              rowActionId(plan, "run")
            ),
          },
        ]
      : []),
    ...(canManagePlans
      ? [
          { isSeparator: true },
          {
            title: t("actions.delete"),
            onClick: () => onDelete(plan),
            ...deleteActionProps(
              plan.operatorManaged
                ? t("agentic.common.managedByKonveyor")
                : getPlanDeleteBlocker(plan, t),
              rowActionId(plan, "delete")
            ),
          },
        ]
      : []),
  ];
};
