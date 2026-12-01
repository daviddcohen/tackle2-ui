import * as React from "react";
import { flushSync } from "react-dom";

import {
  HubRef,
  PlanRun,
  StageAttention,
  StageRun,
  getOrderedStageRuns,
  getStageAttention,
  stageApplicationStatusOf,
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

/** Why a stage did not run for an application whose own run ended. */
const notRunAttention = (
  planRun: PlanRun,
  applicationId: number | undefined
): StageAttention => {
  const failed = getOrderedStageRuns(planRun).find(
    (stage) =>
      stageApplicationStatusOf(stage, applicationId)?.status === "Failed"
  );
  return failed != null
    ? {
        kind: "pending",
        key: "agentic.stageAttention.didNotRunStageFailed",
        values: { stage: failed.name },
      }
    : { kind: "pending", key: "agentic.stageAttention.didNotRunRunFailed" };
};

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
 * opened for. A failed shown agent run is that application's failure while
 * others still work on the stage: the decision alert shows, and names the
 * application in a run on several. An application whose own run ended before
 * the stage reads why it did not run, not when the stage starts for the others;
 * one whose run is held at the stage reads no pending alert (its status line
 * says On hold).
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
  // The shown application's own part needs the person too when its agent
  // run is gone (deleted, which failed its run).
  const ownPartFailed =
    isSeveral && agentRun == null && selection.ownPart?.status === "Failed";
  const isAttentionHere =
    attentionApplications.some(
      (application) => application.id === selectedId
    ) ||
    (ownPartFailed && stageRun?.status === "Failed");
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
    (agentRun?.phase === "Failed" || ownPartFailed)
      ? { kind: "failed", stageRun }
      : undefined;
  // An application whose own run ended before the stage never runs it
  // ("Not run"), whatever the other applications do: say why, naming the
  // stage it failed.
  const ownNotRun: StageAttention | undefined =
    isSeveral &&
    planRun != null &&
    selection.ownPart?.status === "Pending" &&
    selection.ownPart.runEnded
      ? notRunAttention(planRun, selectedId)
      : undefined;
  const ownAttention = liveApproval ?? ownFailure ?? ownNotRun;
  const stageAttention =
    planRun != null && stageRun != null
      ? getStageAttention(planRun, stageRun, {
          stageApproval: capabilities.stageApproval,
        })
      : undefined;
  // While the shown application's run is held at the stage, the status line
  // says why: the stage does not start when the previous one finishes.
  const attention =
    ownAttention ??
    (selection.heldReason != null && stageAttention?.kind === "pending"
      ? undefined
      : stageAttention);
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
    /**
     * "Show {application}" in the pointer: the application, the action, and
     * every application that needs a person.
     */
    pointer:
      pointerApplication != null
        ? {
            application: pointerApplication,
            applications: attentionApplications,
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
