import { useTranslation } from "react-i18next";
import { IAction } from "@patternfly/react-table";

import { MigrationPlan } from "@app/agentic";
import {
  deleteActionProps,
  disabledActionProps,
} from "@app/components/action-props";

import type { RunMigrationPlanOpenOptions } from "../../components/run-migration-plan/run-migration-plan-dialog";

import { getPlanDeleteBlocker } from "./plan-delete";
import { getRunBlocker } from "./plan-run-blocker";

/**
 * The menu item needs an id, so that its disabled reason also shows on keyboard
 * focus.
 */
const rowActionId = (plan: MigrationPlan, action: string) =>
  `migration-plans-table-row-${plan.id}-${action}`;

export interface PlanRowActionsOptions {
  canManagePlans: boolean;
  /** Undefined when the user may not run plans. */
  openRun?: (
    applications: undefined,
    options: RunMigrationPlanOpenOptions
  ) => void;
  onEdit: (plan: MigrationPlan) => void;
  onDelete: (plan: MigrationPlan) => void;
}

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
            ...disabledActionProps(
              plan.operatorManaged
                ? t("agentic.common.managedByKonveyor")
                : undefined,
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
              openRun(undefined, {
                plan: { id: plan.id, name: plan.name },
              }),
            ...disabledActionProps(
              getRunBlocker(plan, t),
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
