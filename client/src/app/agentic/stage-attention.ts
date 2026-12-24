import { getOrderedStageRuns, isTerminalRunPhase } from "./projection";
import { PlanRun, StageRun } from "./types";

export type StageAttention =
  | { kind: "approval"; stageRun: StageRun; next?: StageRun }
  /** `stageRun` is undefined when the run failed without a failed stage. */
  | { kind: "failed"; stageRun?: StageRun }
  /** A stage page whose stage has not run: why, as an i18n key and values. */
  | { kind: "pending"; key: string; values?: Record<string, string> };

/**
 * What a plan run needs from a person or, when `stageRun` is given, what that
 * stage needs on its own page. `stageApproval` says whether an approval holds
 * the next stage back.
 */
export function getStageAttention(run: PlanRun): StageAttention | undefined;
export function getStageAttention(
  run: PlanRun,
  stageRun: StageRun | undefined,
  options: { stageApproval: boolean }
): StageAttention | undefined;
export function getStageAttention(
  run: PlanRun,
  stageRun?: StageRun,
  { stageApproval }: { stageApproval: boolean } = { stageApproval: false }
): StageAttention | undefined {
  const ordered = getOrderedStageRuns(run);
  const nextOf = (stage: StageRun) =>
    ordered[ordered.findIndex((s) => s.stageId === stage.stageId) + 1];

  if (stageRun == null) {
    const awaiting = ordered.find((s) => s.status === "AwaitingApproval");
    if (awaiting) {
      return { kind: "approval", stageRun: awaiting, next: nextOf(awaiting) };
    }
    const failed = ordered.find((s) => s.status === "Failed");
    if (failed) return { kind: "failed", stageRun: failed };
    return run.status === "Failed" ? { kind: "failed" } : undefined;
  }

  switch (stageRun.status) {
    case "AwaitingApproval":
      return { kind: "approval", stageRun, next: nextOf(stageRun) };
    case "Failed":
      return { kind: "failed", stageRun };
    case "Pending": {
      // Its agent run exists and waits for its sandbox or its Agent.
      if (stageRun.starting) {
        return { kind: "pending", key: "agentic.stageAttention.starting" };
      }
      if (run.status === "Failed") {
        const failed = ordered.find((s) => s.status === "Failed");
        return failed
          ? {
              kind: "pending",
              key: "agentic.stageAttention.didNotRunStageFailed",
              values: { stage: failed.name },
            }
          : {
              kind: "pending",
              key: "agentic.stageAttention.didNotRunRunFailed",
            };
      }
      // Any other ended run (a canceled one) starts no stage.
      if (isTerminalRunPhase(run.status)) return undefined;
      const previous =
        ordered[ordered.findIndex((s) => s.stageId === stageRun.stageId) - 1];
      if (previous == null) {
        return { kind: "pending", key: "agentic.stageAttention.startsWithRun" };
      }
      return {
        kind: "pending",
        key:
          stageApproval && previous.requiresApproval && !previous.approvedAt
            ? "agentic.stageAttention.startsAfterApproval"
            : "agentic.stageAttention.startsAfterStage",
        values: { stage: previous.name },
      };
    }
    case "Running":
    case "Succeeded":
    case "Canceled":
      return undefined;
    default:
      stageRun.status satisfies never;
      return undefined;
  }
}
