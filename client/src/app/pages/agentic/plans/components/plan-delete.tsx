import * as React from "react";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { MigrationPlan } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import { useDeleteMigrationPlanMutation } from "@app/queries/agentic";

import { targetProfileName } from "./target-profiles";

/**
 * Why the plan cannot be deleted, or undefined when it can. An unknown use
 * blocks the delete too.
 */
export const getPlanDeleteBlocker = (
  plan: MigrationPlan,
  t: TFunction
): string | undefined => {
  const paths = capabilities.targetProfilePlans ? plan.migrationPaths : [];
  if (plan.runCount == null || paths == null) {
    return t("agentic.common.usageUnchecked");
  }
  if (plan.runCount > 0) {
    return t("agentic.plan.deleteUsedByRuns", { count: plan.runCount });
  }
  if (paths.length === 0) {
    return undefined;
  }
  return t("agentic.plan.deleteUsedByTargetProfiles", {
    profiles:
      paths.length === 1
        ? targetProfileName(t, paths[0].targetProfile, paths[0].archetype)
        : t("message.targetProfileCount", { count: paths.length }),
  });
};

export const useDeletePlanDialog = (
  onDeleted?: () => void,
  focusAfterDelete?: React.RefObject<HTMLElement>
) => {
  const { t } = useTranslation();
  const { requestDelete, deleteDialog, isDeleting } =
    useDeleteWithConfirm<MigrationPlan>({
      useDeleteMutation: useDeleteMigrationPlanMutation,
      title: t("agentic.plan.deleteTitle"),
      message: (plan) =>
        t("agentic.plan.deleteDescription", { plan: plan.name }),
      deletedMessage: t("agentic.plan.deleted"),
      onDeleted,
      focusAfterDelete,
    });
  return { requestDelete, dialog: deleteDialog, isDeleting };
};
