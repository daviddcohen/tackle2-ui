/**
 * What an AgentRun says about how it ended, ported from upstream tackle2-ui
 * (`pages/agent-runs/runOutcome.ts` and `RunConditionSummary.tsx`'s
 * condition choice). Pure: it reads the merged contract only.
 */
import {
  AGENT_RUN_REASONS,
  type AgentRun,
  type Condition,
  type HarnessTerminationData,
  READY_CONDITION,
  SUCCEEDED_CONDITION,
  VERIFICATION_REASONS,
  VERIFIED_CONDITION,
  WORKFLOW_RUN_REASONS,
} from "@app/api/agentic/contract";

import type { AgentRunVerification, AgentRunVerificationResult } from "./types";

/**
 * ACP stop reasons that only say how the agent's last turn ended, not that
 * anything went wrong. A run that stops on one of these has no failure to
 * report, so they never reach the viewer as a reason.
 */
const BENIGN_STOP_REASONS = new Set([
  "end_turn",
  "max_tokens",
  "max_turn_requests",
  "refusal",
  "cancelled",
]);

/**
 * Reasons that describe healthy progress rather than a problem: a run in
 * flight carries Ready=False/Running (or StageRunning on a workflow run) by
 * design, and a finished one Ready=True/Succeeded.
 */
const PROGRESS_REASONS = new Set([
  "Running",
  "SandboxCreated",
  "StageRunning",
  "Succeeded",
  "StageSucceeded",
]);

/**
 * The harness's `stopReason` when it explains a failure, or undefined when
 * it only records how the turn ended (see BENIGN_STOP_REASONS).
 */
export function failureStopReason(
  terminationData?: HarnessTerminationData
): string | undefined {
  const stopReason = terminationData?.stopReason;
  if (typeof stopReason !== "string") return undefined;
  const text = stopReason.trim();
  if (!text || BENIGN_STOP_REASONS.has(text)) return undefined;
  return text;
}

/**
 * The `stopReason` of a termination message written as JSON, as written;
 * undefined for any other message.
 */
const rawStopReason = (message?: string): string | undefined => {
  if (typeof message !== "string") return undefined;
  const text = message.trim();
  if (!text.startsWith("{") || !text.endsWith("}")) return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const stopReason = (parsed as HarnessTerminationData).stopReason;
    return typeof stopReason === "string" ? stopReason : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The readable part of a termination message. The controller copies the
 * agent container's whole termination log into the Succeeded condition, and
 * the Konveyor harness writes that as JSON (agentic-controller#189), whose
 * `stopReason` is the only sentence worth showing. Returns undefined for
 * anything that is not such a JSON object, and for a stop reason that only
 * says how the turn ended (`failureStopReason`), so callers keep their own
 * text.
 */
export function unwrapStopReason(message?: string): string | undefined {
  return failureStopReason({ stopReason: rawStopReason(message) });
}

/**
 * The condition that explains why a run is where it is, when that is worth
 * saying: `Succeeded` (the terminal outcome), else `Ready`, where older
 * controllers park every failure. Undefined while it reads True or only
 * describes healthy progress.
 */
export function explanatoryCondition(
  conditions?: Condition[]
): Condition | undefined {
  const succeeded = conditions?.find((c) => c.type === SUCCEEDED_CONDITION);
  const ready = conditions?.find((c) => c.type === READY_CONDITION);
  const condition = succeeded ?? ready;
  if (!condition || condition.status === "True") return undefined;
  if (!condition.reason || PROGRESS_REASONS.has(condition.reason)) {
    return undefined;
  }
  return condition;
}

/**
 * The message of the explanatory condition. For a failed run
 * (Succeeded=False, reason Failed) the harness's `stopReason` is the
 * readable part of what the controller copied there, unless it only says
 * how the turn ended ("cancelled" for a question nobody answered,
 * "end_turn" after a crash): then the condition says nothing worth showing.
 * Every other message is shown as is (plain text, the controller's own
 * LimitReached text, or JSON from a harness with a different schema).
 */
export function explanatoryMessage(
  condition?: Condition,
  terminationData?: HarnessTerminationData
): string | undefined {
  const isHarnessFailure =
    condition?.type === SUCCEEDED_CONDITION &&
    condition.status === "False" &&
    condition.reason === AGENT_RUN_REASONS.failed;
  const stopReason = terminationData?.stopReason;
  if (isHarnessFailure && typeof stopReason === "string" && stopReason.trim()) {
    return failureStopReason(terminationData);
  }
  return rawStopReason(condition?.message) != null
    ? unwrapStopReason(condition?.message)
    : condition?.message;
}

/**
 * Why a failed AgentRun failed: the harness's own sentence, else what the
 * explanatory condition says. Undefined for a run that has not failed or
 * that says nothing.
 */
export function runFailureReason(
  run: Pick<AgentRun, "status">
): string | undefined {
  const { status } = run;
  if (status?.phase !== "Failed") return undefined;
  const reason =
    failureStopReason(status.terminationData) ??
    explanatoryMessage(
      explanatoryCondition(status.conditions),
      status.terminationData
    );
  const text = reason?.trim();
  return text ? text : undefined;
}

/**
 * Why a run the controller has not started waits: its explanatory
 * condition's message while the run is Pending (the CRDs default the phase
 * to Pending) and has no start time. An AgentRun whose Agent is not Ready
 * waits with Succeeded=Unknown (AgentNotReady; GatewayNotFound and
 * SandboxCreationFailed likewise), and one whose sandbox pod does not run
 * yet with PodNotRunning (the pod cannot be scheduled, or a container
 * waits for its image); an AgentWorkflowRun whose AgentWorkflow is not
 * Ready with Ready=False (WorkflowNotReady). Each starts by itself once the
 * cause is gone, and nothing ends the wait unless the controller has a
 * startup deadline. Undefined once the run has started, and when nothing
 * explains the wait (a Sandbox just created).
 */
export function waitingReason(status?: {
  phase?: string;
  startTime?: string;
  conditions?: Condition[];
}): string | undefined {
  if (status?.phase && status.phase !== "Pending") return undefined;
  if (status?.startTime) return undefined;
  const text = explanatoryMessage(
    explanatoryCondition(status?.conditions)
  )?.trim();
  return text ? text : undefined;
}

/** The phases after which a run never changes. */
const TERMINAL_PHASES = new Set(["Succeeded", "Failed"]);

/**
 * Why a workflow run that started and has not ended does not move: its
 * Ready condition's message when it is neither progress nor a stage's.
 * The controller holds a started run whose AgentWorkflow turned not Ready
 * (WorkflowNotReady): its stage's AgentRun may end, but the run neither
 * advances nor ends until the plan is Ready again. It retries a stage
 * AgentRun it could not create (AgentRunCreationFailed) the same way.
 * Undefined before the run starts (`waitingReason`) and once it ended.
 */
export function heldReason(status?: {
  phase?: string;
  startTime?: string;
  conditions?: Condition[];
}): string | undefined {
  if (!status?.startTime) return undefined;
  if (status.phase != null && TERMINAL_PHASES.has(status.phase)) {
    return undefined;
  }
  const text = explanatoryMessage(
    explanatoryCondition(status.conditions)
  )?.trim();
  return text ? text : undefined;
}

/**
 * Why a failed workflow run failed, when no stage says: its Ready
 * condition's message for a run-level outcome, such as its AgentWorkflow
 * deleted (WorkflowNotFound), a stage's AgentRun deleted (AgentRunDeleted)
 * or a parameter the stage cannot resolve (InvalidParams). Undefined for a
 * stage failure (StageFailed: its AgentRun gives the reason) and for a run
 * that has not failed.
 */
export function workflowRunFailureReason(status?: {
  phase?: string;
  conditions?: Condition[];
}): string | undefined {
  if (status?.phase !== "Failed") return undefined;
  const condition = explanatoryCondition(status.conditions);
  if (condition?.reason === WORKFLOW_RUN_REASONS.stageFailed) return undefined;
  const text = explanatoryMessage(condition)?.trim();
  return text ? text : undefined;
}

/** The `Verified` reasons that are not a pass, by their verdict. */
const NOT_PASSED = new Map<string, AgentRunVerificationResult>([
  [VERIFICATION_REASONS.failed, "failed"],
  [VERIFICATION_REASONS.incomplete, "incomplete"],
  [VERIFICATION_REASONS.notRun, "notRun"],
  [VERIFICATION_REASONS.notReported, "notReported"],
]);

/** A commit id, as the controller accepts one before naming it. */
const COMMIT = /^[0-9a-f]{7,64}$/i;

/**
 * The verdict on the tree an AgentRun pushed: its `Verified` condition,
 * which the controller sets once the agent container exited, with the
 * harness's own reason and the commit it measured
 * (`terminationData.verification`). Undefined while the run has no such
 * condition: it has not ended, it never started, or the controller
 * predates it. Only VerificationPassed with status True is a pass. The
 * controller may add reasons, so one this UI does not know reads
 * `unknown` and claims nothing.
 */
export function runVerification(
  run: Pick<AgentRun, "status">
): AgentRunVerification | undefined {
  const condition = run.status?.conditions?.find(
    (candidate) => candidate.type === VERIFIED_CONDITION
  );
  if (condition == null) return undefined;
  const result: AgentRunVerificationResult =
    condition.reason === VERIFICATION_REASONS.passed
      ? condition.status === "True"
        ? "passed"
        : "unknown"
      : (NOT_PASSED.get(condition.reason ?? "") ?? "unknown");
  // Another harness may write another object: read only what type-checks.
  const record: unknown = run.status?.terminationData?.verification;
  const field = (key: "reason" | "commit") => {
    if (typeof record !== "object" || record === null) return undefined;
    const value: unknown = (record as Record<string, unknown>)[key];
    return typeof value === "string" ? value.trim() : undefined;
  };
  const reason = field("reason");
  const commit = field("commit");
  return {
    result,
    ...(reason ? { reason } : {}),
    ...(commit != null && COMMIT.test(commit) ? { commit } : {}),
  };
}
