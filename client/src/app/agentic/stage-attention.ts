import { getOrderedStageRuns } from "./projection";
import { PlanRun, StageRun } from "./types";

/** What a run or stage needs from a person, if anything. */
export type StageAttention =
  | { kind: "approval"; stageRun: StageRun; next?: StageRun }
  /** `stageRun` is undefined when the run failed without a failed stage. */
  | { kind: "failed"; stageRun?: StageRun }
  /** A stage page whose stage has not run: why, as an i18n key and values. */
  | { kind: "pending"; key: string; values?: Record<string, string> };

/**
 * The attention a run needs (`stageRun` omitted: the stage awaiting approval,
 * else the failed stage or the failed run), or that one stage needs on its
 * own page, where a stage that has not run also says why.
 * Only the run's own stage snapshot is read. `stageApproval` says whether
 * an approval holds the next stage back (durable stage approvals); without
 * it a stage starts when the previous one finishes. A caller that names a
 * stage must say which (`capabilities.stageApproval`).
 */
export function getStageAttention(planRun: PlanRun): StageAttention | undefined;
export function getStageAttention(
  planRun: PlanRun,
  stageRun: StageRun | undefined,
  options: { stageApproval: boolean }
): StageAttention | undefined;
export function getStageAttention(
  planRun: PlanRun,
  stageRun?: StageRun,
  { stageApproval }: { stageApproval: boolean } = { stageApproval: false }
): StageAttention | undefined {
  const ordered = getOrderedStageRuns(planRun);
  const nextOf = (stage: StageRun) =>
    ordered[ordered.findIndex((s) => s.stageId === stage.stageId) + 1];

  if (stageRun == null) {
    const awaiting = ordered.find((s) => s.status === "AwaitingApproval");
    if (awaiting) {
      return { kind: "approval", stageRun: awaiting, next: nextOf(awaiting) };
    }
    const failed = ordered.find((s) => s.status === "Failed");
    if (failed) return { kind: "failed", stageRun: failed };
    return planRun.status === "Failed" ? { kind: "failed" } : undefined;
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
      if (planRun.status === "Failed") {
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
    default:
      return undefined;
  }
}
