import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";

import { EntityId, StageAgentRun, StageRun } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useAcpSession, useApproveStageMutation } from "@app/queries/agentic";
import { agenticAcpScopes } from "@app/scopes";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { LiveSessionNotice } from "../../components/stage-attention-alert";

/**
 * Approves a stage of a plan run, for the plan run page and the stage page
 * alike. The returned promise rejects on failure, so `StageAttentionAlert`
 * closes its confirm either way.
 *
 * With durable stage approvals (`stageApproval`) `approve` sends the
 * stage's decision: a "{stage} approved" toast on success, the server's
 * message on failure.
 *
 * Otherwise approvals are live (`liveApprovals`): the stage page passes
 * the stage and its shown agent run (`live`), and while that agent run
 * runs a stage that requires approval, the page attaches to its live
 * session (with `agenticAcpScopes`). `permissionRequest` is the agent's
 * request the page shows, and `approve` lets the agent go ahead with the
 * request its confirm was opened for (`requestId`), never another one; a
 * toast then says what the agent did ("Request approved" once the action
 * runs), or that the request had already closed and nothing was sent. A
 * request that closes without this page's answer is reported in a
 * toast, and `liveSession` is the page's notice while it cannot approve
 * the agent's requests (the session lost, or requests denied after one went
 * unanswered). Without a request `approve` is undefined, as on a page that
 * passes no `live`.
 */
export const useApproveStage = (
  runId: EntityId,
  live?: { stageRun?: StageRun; agentRun?: StageAgentRun }
) => {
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

  const canAttach = useHasSomeScopes(agenticAcpScopes);
  const agentRun = live?.agentRun;
  const session = useAcpSession(agentRun?.name, {
    enabled:
      capabilities.liveApprovals &&
      canAttach &&
      live?.stageRun?.requiresApproval === true &&
      agentRun?.phase === "Running" &&
      agentRun.acpReady === true,
    onClosedElsewhere: (closure) =>
      pushNotification(
        closure === "denied"
          ? {
              title: t("agentic.stageAttention.liveDenied"),
              message: t("agentic.stageAttention.liveDeniedBody"),
              variant: "warning",
            }
          : {
              title: t("agentic.stageAttention.liveAnsweredElsewhere"),
              message: t("agentic.stageAttention.liveAnsweredElsewhereBody"),
              variant: "info",
            }
      ),
    onApproved: (outcome) =>
      pushNotification(
        outcome === "ran"
          ? {
              title: t("agentic.stageAttention.liveApproved"),
              variant: "success",
            }
          : outcome === "failed"
            ? {
                title: t("agentic.stageAttention.liveActionFailed"),
                message: t("agentic.stageAttention.liveActionFailedBody"),
                variant: "warning",
              }
            : {
                title: t("agentic.stageAttention.liveApprovalSent"),
                message: t("agentic.stageAttention.liveApprovalSentBody"),
                variant: "info",
              }
      ),
  });
  const request = session.pending;
  const approveRequest = async (_stageRun: StageRun, requestId?: string) => {
    if (requestId == null) return;
    if (!session.approve(requestId)) {
      pushNotification({
        title: t("agentic.stageAttention.liveNotSent"),
        message: t("agentic.stageAttention.liveNotSentBody"),
        variant: "warning",
      });
    }
  };

  return {
    approve: capabilities.stageApproval
      ? approve
      : request != null
        ? approveRequest
        : undefined,
    isApproving: isPending,
    /** The live permission request of the shown agent run, while one is pending. */
    permissionRequest: request,
    /** Why the page cannot approve the agent's requests, with the way back. */
    liveSession:
      session.problem != null && request == null
        ? ({
            problem: session.problem,
            isReconnecting: session.isReconnecting,
            onReconnect: session.reconnect,
          } satisfies LiveSessionNotice)
        : undefined,
  };
};
