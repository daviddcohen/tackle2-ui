import * as React from "react";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { MigrationPlan } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import { useDeleteMigrationPlanMutation } from "@app/queries/agentic";

/**
 * Why `plan` cannot be deleted, or undefined when it can: the list row and
 * the detail Actions menu say the same thing. In the server's order: a plan
 * with runs, then a plan that target profiles use (with how many
 * applications it can migrate, when it has any). Usage the server did not
 * report blocks the delete. Without `targetProfilePlans` no target profile
 * can use a plan, so only its runs are checked.
 */
export const getPlanDeleteBlocker = (
  plan: MigrationPlan,
  t: TFunction
): string | undefined => {
  if (!capabilities.targetProfilePlans) {
    if (plan.runCount == null) {
      return t("agentic.common.usageUnchecked");
    }
    return plan.runCount > 0
      ? t("agentic.plan.deleteUsedByRuns", { count: plan.runCount })
      : undefined;
  }
  if (
    plan.runCount == null ||
    plan.applicationImpact == null ||
    plan.migrationPaths == null
  ) {
    return t("agentic.common.usageUnchecked");
  }
  if (plan.runCount > 0) {
    return t("agentic.plan.deleteUsedByRuns", { count: plan.runCount });
  }
  const paths = plan.migrationPaths;
  if (paths.length === 0) {
    return undefined;
  }
  const profiles = paths.map(({ archetype, targetProfile }) =>
    t("agentic.skill.targetProfileOption", {
      profile: targetProfile.name,
      archetype: archetype.name,
    })
  );
  return plan.applicationImpact.matching > 0
    ? t("agentic.plan.deleteMatchingApplications", {
        count: plan.applicationImpact.matching,
        profiles,
      })
    : t("agentic.plan.deleteAssigned", { count: paths.length, profiles });
};

/**
 * The plan delete confirm (no title icon, no consequence sentence), its
 * mutation and its toasts. `onDeleted` and `focusAfterDelete` are
 * `useDeleteWithConfirm`'s: a detail page navigates to the list, a list
 * moves focus to its Create button.
 */
export const useDeletePlanDialog = (
  onDeleted?: () => void,
  focusAfterDelete?: React.RefObject<HTMLElement>
) => {
  const { t } = useTranslation();
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<MigrationPlan>({
    useDeleteMutation: useDeleteMigrationPlanMutation,
    title: t("agentic.plan.deleteTitle"),
    message: (plan) => t("agentic.plan.deleteDescription", { plan: plan.name }),
    deletedMessage: t("agentic.plan.deleted"),
    onDeleted,
    focusAfterDelete,
  });
  return { requestDelete, dialog: deleteDialog };
};
