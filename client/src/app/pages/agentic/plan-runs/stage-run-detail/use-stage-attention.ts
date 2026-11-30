import * as React from "react";
import { flushSync } from "react-dom";

import {
  HubRef,
  PlanRun,
  StageAttention,
  StageRun,
  getStageAttention,
  stageAttentionApplications,
} from "@app/agentic";
import { LivePermissionRequest } from "@app/queries/agentic";

import { StageAgentRunSelection } from "./use-stage-agent-run";

const NO_APPLICATIONS: HubRef[] = [];

/**
 * How the attention alert shows:
 * - "decision": the full alert with its actions, on every tab that offers
 *   a decision. A run on one application, the pending explanation, the
 *   application that waits or failed, and a run whose agent runs name no
 *   application (nothing tells the applications apart, as in a run on
 *   one application).
 * - "pointer": another application waits or failed: Details names it and
 *   offers only "Show {application}".
 * - "plain": the agent runs could not be read, so the application that
 *   needs a person is unknown: Details says what happened to the stage,
 *   with no actions.
 * - none while the agent runs load in a run on several applications.
 */
export type StageAlertMode = "decision" | "pointer" | "plain";

/**
 * What the stage needs from a person and where the stage page says so. In
 * a run on several applications the decision alert shows on the pages of
 * the applications whose agent run waits for the stage's decision or
 * failed; on another application's page Details points to them instead,
 * and "Show {application}" selects the first one and moves focus to the
 * application toggle (`toggleRef`), which then names it.
 *
 * A live permission request of the shown agent run (`permissionRequest`)
 * is an approval of the shown application: the decision alert shows, and
 * names the application in a run on several.
 */
export const useStageAttention = ({
  planRun,
  stageRun,
  selection,
  canApprove,
  canRunMigrationPlan,
  permissionRequest,
}: {
  planRun?: PlanRun;
  stageRun?: StageRun;
  selection: StageAgentRunSelection;
  /** Approve is offered (the scope, and a server with stage approvals). */
  canApprove: boolean;
  /** "Run migration plan" is offered after a failure. */
  canRunMigrationPlan: boolean;
  /** The shown agent run's live permission request, while one is pending. */
  permissionRequest?: LivePermissionRequest;
}) => {
  const toggleRef = React.useRef<HTMLButtonElement>(null);
  const { isSeveral, agentRuns, isLoading, isUnavailable, selectedId, select } =
    selection;
  const attentionApplications =
    isSeveral && planRun != null
      ? stageAttentionApplications(
          agentRuns,
          stageRun?.status,
          planRun.applications
        )
      : NO_APPLICATIONS;
  const isAttentionHere = attentionApplications.some(
    (application) => application.id === selectedId
  );
  const liveApproval: StageAttention | undefined =
    permissionRequest != null && stageRun != null
      ? { kind: "approval", stageRun }
      : undefined;
  const attention =
    liveApproval ??
    (planRun != null && stageRun != null
      ? getStageAttention(planRun, stageRun)
      : undefined);
  const alertMode: StageAlertMode | undefined =
    attention == null
      ? undefined
      : liveApproval != null || attention.kind === "pending" || !isSeveral
        ? "decision"
        : isLoading
          ? undefined
          : isUnavailable && agentRuns.length === 0
            ? "plain"
            : attentionApplications.length === 0 || isAttentionHere
              ? "decision"
              : "pointer";
  const pointerApplication =
    alertMode === "pointer" ? attentionApplications[0] : undefined;
  return {
    attention,
    alertMode,
    /** Named only when one application needs the person. */
    attentionName:
      liveApproval != null
        ? isSeveral
          ? planRun?.applications.find(({ id }) => id === selectedId)?.name
          : undefined
        : attentionApplications.length === 1
          ? attentionApplications[0].name
          : undefined,
    /**
     * Transcript, Logs and YAML open with the alert of a stage that waits
     * for this user's decision (Approve, or Run migration plan after a
     * failure). An alert with nothing to decide, and the pending alert,
     * stay on Details.
     */
    offersDecision:
      alertMode === "decision" &&
      ((attention?.kind === "approval" && canApprove) ||
        (attention?.kind === "failed" && canRunMigrationPlan)),
    /** "Show {application}" in the pointer: the application and the action. */
    pointer:
      pointerApplication != null
        ? {
            application: pointerApplication,
            onShow: () => {
              flushSync(() => select(pointerApplication.id));
              // Like the Select, focus lands on the toggle.
              toggleRef.current?.focus();
            },
          }
        : undefined,
    toggleRef,
  };
};
