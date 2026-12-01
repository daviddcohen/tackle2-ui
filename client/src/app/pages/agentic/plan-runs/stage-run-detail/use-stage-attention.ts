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
import { capabilities } from "@app/agentic/capabilities";

import { StagePermissionRequest } from "../components/use-approve-stage";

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
 * A live permission request of one of the stage's agent runs
 * (`permissionRequest`) is an approval of that agent run's application,
 * whichever application the page shows: the decision alert shows, and
 * names that application in a run on several. While it is another
 * application's than the shown one, "Show {application}" in the alert
 * (`showRequester`) selects it, as the pointer does; the selection never
 * moves by itself, and the confirm still answers only the request it was
 * opened for. A failed shown agent run is
 * that application's failure while others still work on the stage: the
 * decision alert shows, and names the application in a run on several.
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
  /** The oldest live permission request of the stage's agent runs, while one is pending. */
  permissionRequest?: StagePermissionRequest;
}) => {
  const toggleRef = React.useRef<HTMLButtonElement>(null);
  const {
    isSeveral,
    agentRuns,
    agentRun,
    isLoading,
    isUnavailable,
    selectedId,
    select,
  } = selection;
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
  // The stage's status is the aggregate, which reads Running while another
  // application still works on the stage: an application whose own agent
  // run failed reads its own failure.
  const ownFailure: StageAttention | undefined =
    isSeveral &&
    stageRun != null &&
    stageRun.status !== "Failed" &&
    agentRun?.phase === "Failed"
      ? { kind: "failed", stageRun }
      : undefined;
  const ownAttention = liveApproval ?? ownFailure;
  const attention =
    ownAttention ??
    (planRun != null && stageRun != null
      ? getStageAttention(planRun, stageRun, {
          stageApproval: capabilities.stageApproval,
        })
      : undefined);
  const alertMode: StageAlertMode | undefined =
    attention == null
      ? undefined
      : ownAttention != null || attention.kind === "pending" || !isSeveral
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
  // Like the Select, focus lands on the toggle, which then names it.
  const show = (application: HubRef) => () => {
    flushSync(() => select(application.id));
    toggleRef.current?.focus();
  };
  const requesterId = permissionRequest?.applicationId;
  const requester =
    isSeveral && requesterId != null && requesterId !== selectedId
      ? planRun?.applications.find(({ id }) => id === requesterId)
      : undefined;
  return {
    attention,
    alertMode,
    /** Named only when one application needs the person. */
    attentionName:
      liveApproval != null
        ? permissionRequest?.applicationName
        : ownFailure != null
          ? planRun?.applications.find(({ id }) => id === selectedId)?.name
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
            onShow: show(pointerApplication),
          }
        : undefined,
    /**
     * "Show {application}" in the decision alert: the application whose
     * live request it shows, while the page shows another one.
     */
    showRequester:
      requester != null
        ? { application: requester, onShow: show(requester) }
        : undefined,
    toggleRef,
  };
};
