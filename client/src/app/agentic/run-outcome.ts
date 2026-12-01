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
} from "@app/api/agentic/contract";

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
 * The readable part of a termination message. The controller copies the
 * agent container's whole termination log into the Succeeded condition, and
 * the Konveyor harness writes that as JSON (agentic-controller#189), whose
 * `stopReason` is the only sentence worth showing. Returns undefined for
 * anything that is not such a JSON object, so callers keep their own text.
 */
export function unwrapStopReason(message?: string): string | undefined {
  if (typeof message !== "string") return undefined;
  const text = message.trim();
  if (!text.startsWith("{") || !text.endsWith("}")) return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const stopReason = (parsed as HarnessTerminationData).stopReason;
    return typeof stopReason === "string" && stopReason.trim()
      ? stopReason.trim()
      : undefined;
  } catch {
    return undefined;
  }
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
 * readable part of what the controller copied there; every other message is
 * shown as is (plain text, the controller's own LimitReached text, or JSON
 * from a harness with a different schema).
 */
export function explanatoryMessage(
  condition?: Condition,
  terminationData?: HarnessTerminationData
): string | undefined {
  const stopReason = terminationData?.stopReason;
  if (
    condition?.type === SUCCEEDED_CONDITION &&
    condition.status === "False" &&
    condition.reason === AGENT_RUN_REASONS.failed &&
    typeof stopReason === "string" &&
    stopReason.trim() !== ""
  ) {
    return stopReason;
  }
  return unwrapStopReason(condition?.message) ?? condition?.message;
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
 * to Pending) and has neither a start time nor a Sandbox. An AgentRun whose
 * Agent is not Ready waits with Succeeded=Unknown (AgentNotReady;
 * GatewayNotFound and SandboxCreationFailed likewise), an AgentWorkflowRun
 * whose AgentWorkflow is not Ready with Ready=False (WorkflowNotReady);
 * either starts by itself once the cause is fixed. Undefined once the run
 * has started (a created Sandbox waiting for its pod is a normal start), and
 * when nothing explains the wait.
 */
export function waitingReason(status?: {
  phase?: string;
  startTime?: string;
  sandboxName?: string;
  conditions?: Condition[];
}): string | undefined {
  if (status?.phase && status.phase !== "Pending") return undefined;
  if (status?.startTime || status?.sandboxName) return undefined;
  const text = explanatoryMessage(
    explanatoryCondition(status?.conditions)
  )?.trim();
  return text ? text : undefined;
}
