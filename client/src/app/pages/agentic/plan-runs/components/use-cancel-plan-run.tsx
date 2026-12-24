import * as React from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { ButtonVariant } from "@patternfly/react-core";

import { PlanRun, isTerminalRunPhase } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { useNotifications } from "@app/components/NotificationsContext";
import { EntityDetailAction } from "@app/components/entity-detail/entity-detail";
import { useCancelPlanRunsMutation } from "@app/queries/agentic";
import { agenticWorkflowRunsCancelScopes } from "@app/scopes";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { isNeverStarted } from "../../components/plan-run-rows";

export const useCancelPlanRun = (
  planRun: PlanRun | undefined,
  onCanceled?: () => void
): { action?: EntityDetailAction; modal: React.ReactNode } => {
  const { t } = useTranslation();
  const { pushNotification } = useNotifications();
  const canCancel =
    useHasSomeScopes(agenticWorkflowRunsCancelScopes) && capabilities.runCancel;
  const [isOpen, setIsOpen] = React.useState(false);
  const { mutate: cancelRuns, isPending } = useCancelPlanRunsMutation(
    () => {
      // The closing dialog returns focus to its button. Close it first, so that
      // `onCanceled` has the last word on focus.
      flushSync(() => setIsOpen(false));
      pushNotification({
        title: t("agentic.planRunsTable.canceled", { count: 1 }),
        variant: "success",
      });
      onCanceled?.();
    },
    (error) => {
      setIsOpen(false);
      pushNotification({
        title: t("agentic.planRunsTable.noneCanceled"),
        message: getAxiosErrorMessage(error),
        variant: "danger",
      });
    }
  );

  const offered =
    canCancel && planRun != null && !isTerminalRunPhase(planRun.status);
  return {
    action: offered
      ? {
          key: "cancel",
          label: t("agentic.planRun.cancel"),
          onClick: () => setIsOpen(true),
        }
      : undefined,
    modal:
      planRun != null ? (
        <ConfirmDialog
          // The run can end while the dialog is open.
          isOpen={isOpen && offered}
          title={t("agentic.planRun.cancelTitle")}
          titleIconVariant="warning"
          // A run that never started pushed no commits.
          message={
            isNeverStarted(planRun) ? null : t("agentic.planRun.cancelBody")
          }
          confirmBtnLabel={t("agentic.planRun.cancel")}
          confirmBtnVariant={ButtonVariant.danger}
          // The X is already named "Close".
          cancelBtnLabel={
            isNeverStarted(planRun)
              ? t("agentic.planRunsTable.cancelKeepNotStarted", { count: 1 })
              : t("agentic.planRunsTable.cancelKeep")
          }
          inProgress={isPending}
          onCancel={() => setIsOpen(false)}
          onClose={() => setIsOpen(false)}
          onConfirm={() => cancelRuns([planRun.name])}
        />
      ) : null,
  };
};
