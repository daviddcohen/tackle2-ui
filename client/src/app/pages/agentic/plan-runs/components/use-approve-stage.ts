import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";

import { PlanRun, StageRun } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useDecidePlanRunsMutation } from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

/**
 * Both are undefined without durable approvals. The promises reject on
 * failure, after the notification, so that the caller can close its dialog.
 */
export const useApproveStage = (planRun: PlanRun | undefined) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const { mutateAsync, isPending } = useDecidePlanRunsMutation(
    () => undefined,
    (error: AxiosError) =>
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      })
  );
  const decide =
    (decision: "approve" | "reject") => async (stageRun: StageRun) => {
      if (planRun == null) return;
      await mutateAsync({
        runs: [{ name: planRun.name, stageId: stageRun.stageId }],
        decision,
      });
      pushNotification({
        title: t(
          decision === "approve"
            ? "agentic.stageAttention.stageApproved"
            : "agentic.stageAttention.stageRejected",
          {
            stage: stageRun.name,
            application: planRun.application?.name ?? planRun.name,
          }
        ),
        variant: "success",
      });
    };

  return {
    approve: capabilities.stageApproval ? decide("approve") : undefined,
    reject: capabilities.stageApproval ? decide("reject") : undefined,
    isApproving: isPending,
  };
};
