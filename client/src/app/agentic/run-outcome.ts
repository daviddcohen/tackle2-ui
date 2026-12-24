import {
  type AgentRunStatus,
  type Condition,
  type HarnessPush,
  type HarnessTerminationData,
  READY_CONDITION,
  SUCCEEDED_CONDITION,
  VERIFICATION_REASONS,
  VERIFIED_CONDITION,
  WORKFLOW_RUN_REASONS,
  isTerminalPhase,
} from "@app/api/agentic/contract";
import type { ProposedRunPhase } from "@app/api/agentic/proposed";

import type {
  AgentRunPush,
  AgentRunVerification,
  AgentRunVerificationResult,
} from "./types";

type RunWithStatus = {
  status?: Omit<AgentRunStatus, "phase"> & { phase?: ProposedRunPhase };
};

/**
 * ACP stop reasons that say how the agent's last turn ended, not that anything
 * went wrong.
 */
const BENIGN_STOP_REASONS = new Set([
  "end_turn",
  "max_tokens",
  "max_turn_requests",
  "refusal",
  "cancelled",
]);

/**
 * The ACP stop reason of a cancelled turn. On a failed run it is the reason for
 * the failure: the harness cancels the turn when nobody answers the agent's
 * question.
 */
export const CANCELLED_STOP_REASON = "cancelled";

const FAILED_OUTCOME = "failed";

/** Reasons that describe progress, not a problem. */
const PROGRESS_REASONS = new Set([
  "Running",
  "SandboxCreated",
  "StageRunning",
  "Succeeded",
  "StageSucceeded",
]);

/** The harness's `stopReason`, when it explains a failure. */
function failureStopReason(
  terminationData?: HarnessTerminationData
): string | undefined {
  const stopReason = terminationData?.stopReason;
  if (typeof stopReason !== "string") return undefined;
  const text = stopReason.trim();
  if (!text) return undefined;
  if (
    text === CANCELLED_STOP_REASON &&
    terminationData?.outcome === FAILED_OUTCOME
  ) {
    return text;
  }
  return BENIGN_STOP_REASONS.has(text) ? undefined : text;
}

/** Undefined for a message that is not the harness's JSON. */
const rawTermination = (
  message?: string
): Pick<HarnessTerminationData, "outcome" | "stopReason"> | undefined => {
  if (typeof message !== "string") return undefined;
  const text = message.trim();
  if (!text.startsWith("{") || !text.endsWith("}")) return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const { outcome, stopReason } = parsed as HarnessTerminationData;
    return typeof stopReason === "string" ? { outcome, stopReason } : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The controller copies the harness's whole termination log, which is JSON,
 * into its condition messages. Only its stop reason is worth showing.
 */
const readableMessage = (message?: string): string | undefined => {
  const termination = rawTermination(message);
  return termination != null ? failureStopReason(termination) : message;
};

/** An agent run gives its reason on `Succeeded`, a workflow run on `Ready`. */
function explanatoryCondition(conditions?: Condition[]): Condition | undefined {
  const succeeded = conditions?.find((c) => c.type === SUCCEEDED_CONDITION);
  const ready = conditions?.find((c) => c.type === READY_CONDITION);
  const condition = succeeded ?? ready;
  if (!condition || condition.status === "True") return undefined;
  if (!condition.reason || PROGRESS_REASONS.has(condition.reason)) {
    return undefined;
  }
  return condition;
}

const explanatoryMessage = (conditions?: Condition[]): string | undefined =>
  readableMessage(explanatoryCondition(conditions)?.message)?.trim() ||
  undefined;

export function runFailureReason({
  status,
}: RunWithStatus): string | undefined {
  if (status?.phase !== "Failed") return undefined;
  return (
    failureStopReason(status.terminationData) ??
    explanatoryMessage(status.conditions)
  );
}

/**
 * Why a run that the controller has not started waits, for example for its plan
 * to become Ready. It starts by itself once the cause is gone.
 */
export function waitingReason(status?: {
  phase?: string;
  startTime?: string;
  conditions?: Condition[];
}): string | undefined {
  if (status?.phase && status.phase !== "Pending") return undefined;
  if (status?.startTime) return undefined;
  return explanatoryMessage(status?.conditions);
}

/**
 * Why a started workflow run makes no progress. The controller holds the run
 * while its plan is not Ready, and retries an agent run it could not create.
 */
export function heldReason(status?: {
  phase?: ProposedRunPhase;
  startTime?: string;
  conditions?: Condition[];
}): string | undefined {
  if (!status?.startTime) return undefined;
  if (isTerminalPhase(status.phase)) return undefined;
  return explanatoryMessage(status.conditions);
}

/**
 * Why a workflow run failed, when the reason is not one of its stages. A failed
 * stage's own agent run gives that reason.
 */
export function workflowRunFailureReason(status?: {
  phase?: string;
  conditions?: Condition[];
}): string | undefined {
  if (status?.phase !== "Failed") return undefined;
  const { reason } = explanatoryCondition(status.conditions) ?? {};
  return reason === WORKFLOW_RUN_REASONS.stageFailed
    ? undefined
    : explanatoryMessage(status.conditions);
}

/** The controller's message for a workflow run that failed at a stage. */
export const stageFailedMessage = (stageName: string, detail: string) =>
  `Stage ${JSON.stringify(stageName)} did not succeed: ${detail}`;

const STAGE_FAILED = /^(Stage ".*?" did not succeed)(?:: ([\s\S]*))?$/;

/**
 * Why a workflow run failed, a failed stage included. The controller puts the
 * harness's termination log after the stage's name.
 */
export function planRunFailureReason(status?: {
  phase?: string;
  conditions?: Condition[];
}): string | undefined {
  if (status?.phase !== "Failed") return undefined;
  const text = explanatoryMessage(status.conditions);
  const [, stage, detail] = text?.match(STAGE_FAILED) ?? [];
  if (stage == null) return text;
  const reason = readableMessage(detail);
  return reason != null ? `${stage}: ${reason}` : stage;
}

/**
 * The failure reason without the stage's name, for a place that names the stage
 * already.
 */
export function failureReasonAtStage(reason?: string): string | undefined {
  const [, stage, detail] = reason?.match(STAGE_FAILED) ?? [];
  return stage == null ? reason : detail?.trim() || undefined;
}

/** Puts `cancelledWords` in place of the stop reason of a cancelled turn. */
export const failureReasonText = (
  reason: string,
  cancelledWords: string
): string => {
  const [, stage, detail] = reason.match(STAGE_FAILED) ?? [];
  if ((stage == null ? reason : detail) !== CANCELLED_STOP_REASON) {
    return reason;
  }
  return stage != null ? `${stage}: ${cancelledWords}` : cancelledWords;
};

/** go-git's words for a final push that the repository refused. */
const PUSH_REFUSED =
  /final push:[\s\S]*(authentication required|authorization failed|no anonymous write access)/i;

/**
 * The harness found, before the agent started, that the credential cannot push
 * (agentic-controller#247).
 */
export const isGitWriteAccessReason = (reason?: string): boolean =>
  reason?.toLowerCase().includes("git write access:") ?? false;

/** A failure that a credential fixes, rather than another run. */
export const isGitWriteAccessFailure = (reason?: string): boolean =>
  reason != null &&
  (isGitWriteAccessReason(reason) || PUSH_REFUSED.test(reason));

const NOT_PASSED = new Map<string, AgentRunVerificationResult>([
  [VERIFICATION_REASONS.failed, "failed"],
  [VERIFICATION_REASONS.incomplete, "incomplete"],
  [VERIFICATION_REASONS.notRun, "notRun"],
  [VERIFICATION_REASONS.notReported, "notReported"],
]);

const COMMIT = /^[0-9a-f]{7,64}$/i;

/** Another harness may write another object, so only text is read. */
const textOf = (record: unknown, key: string): string | undefined => {
  if (typeof record !== "object" || record === null) return undefined;
  const value: unknown = (record as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim() || undefined : undefined;
};

const commitOf = (record: unknown, key: string): string | undefined => {
  const commit = textOf(record, key);
  return commit != null && COMMIT.test(commit) ? commit : undefined;
};

/**
 * Undefined while the run has no `Verified` condition: it has not ended, it
 * never started (no image, no start in time), or its controller is older. A
 * verdict this UI does not know claims nothing.
 */
export function runVerification(
  run: RunWithStatus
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
  const record = run.status?.terminationData?.verification;
  return {
    result,
    reason: textOf(record, "reason"),
    commit: commitOf(record, "commit"),
  };
}

const PUSH_STATUSES: readonly string[] = [
  "pushed",
  "noChanges",
  "failed",
] satisfies AgentRunPush["status"][];

/**
 * Undefined when the run does not say what it pushed, which is not the same as
 * "nothing was pushed".
 */
export function runPush(run: RunWithStatus): AgentRunPush | undefined {
  const record: HarnessPush | undefined = run.status?.terminationData?.push;
  const status = textOf(record, "status");
  if (record == null || !status) return undefined;
  return {
    status: PUSH_STATUSES.includes(status)
      ? (status as AgentRunPush["status"])
      : "unknown",
    reason: textOf(record, "reason"),
    branch: textOf(record, "branch"),
    base: commitOf(record, "base"),
    commit: commitOf(record, "commit"),
    commits: Number.isInteger(record.commits) ? record.commits : undefined,
  };
}
