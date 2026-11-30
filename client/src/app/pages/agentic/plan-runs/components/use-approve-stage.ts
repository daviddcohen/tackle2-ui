import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";

import { EntityId, StageRun } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useApproveStageMutation } from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

/**
 * Approves a stage of a plan run, for the plan run page and the stage page
 * alike: a "{stage} approved" toast on success, the server's message on
 * failure. The returned promise rejects on failure, so
 * `StageAttentionAlert` closes its confirm either way. `approve` is
 * undefined on a server without durable stage approvals (`stageApproval`),
 * where no stage waits for a decision to answer here.
 */
export const useApproveStage = (runId: EntityId) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const { mutateAsync, isPending } = useApproveStageMutation(
    () => undefined,
    (error: AxiosError) =>
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      })
  );
  const approve = (stageRun: StageRun) =>
    mutateAsync({ runId, stageId: stageRun.stageId }).then(() =>
      pushNotification({
        title: t("agentic.planRun.stageApproved", { stage: stageRun.name }),
        variant: "success",
      })
    );
  return {
    approve: capabilities.stageApproval ? approve : undefined,
    isApproving: isPending,
  };
};
