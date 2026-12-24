import { getStageAttention } from "./stage-attention";
import { PlanRun, StageRun } from "./types";

const stage = (
  order: number,
  status: StageRun["status"],
  extra: Partial<StageRun> = {}
): StageRun => ({
  stageId: `stage-${order}`,
  name: `Stage ${order}`,
  agent: { id: "1", name: "Agent" },
  instructions: "",
  requiresApproval: false,
  order,
  status,
  ...extra,
});

const run = (status: PlanRun["status"], stageRuns: StageRun[]): PlanRun => ({
  name: "claims-plan-x7k2p",
  plan: { id: "claims-plan", name: "Claims plan" },
  application: { id: 3, name: "Claims" },
  status,
  createdAt: "2026-11-10T10:00:00Z",
  stageRuns,
});

const options = { stageApproval: true };

describe("getStageAttention of one stage", () => {
  it("says a stage of a failed run did not run, because of its failed stage", () => {
    const stageFailed = run("Failed", [
      stage(1, "Failed"),
      stage(2, "Pending"),
    ]);
    expect(
      getStageAttention(stageFailed, stageFailed.stageRuns[1], options)
    ).toEqual({
      kind: "pending",
      key: "agentic.stageAttention.didNotRunStageFailed",
      values: { stage: "Stage 1" },
    });
  });

  it("says when a Pending stage starts: with the run, after a decision or after a stage", () => {
    const pending = run("Pending", [stage(1, "Pending"), stage(2, "Pending")]);
    expect(getStageAttention(pending, pending.stageRuns[0], options)).toEqual({
      kind: "pending",
      key: "agentic.stageAttention.startsWithRun",
    });

    const gated = run("Running", [
      stage(1, "Running", { requiresApproval: true }),
      stage(2, "Pending"),
    ]);
    expect(getStageAttention(gated, gated.stageRuns[1], options)).toEqual({
      kind: "pending",
      key: "agentic.stageAttention.startsAfterApproval",
      values: { stage: "Stage 1" },
    });
    // Once approved, it follows the stage.
    const approved = run("Running", [
      stage(1, "Succeeded", {
        requiresApproval: true,
        approvedAt: "2026-11-10T10:00:00Z",
      }),
      stage(2, "Pending"),
    ]);
    expect(getStageAttention(approved, approved.stageRuns[1], options)).toEqual(
      {
        kind: "pending",
        key: "agentic.stageAttention.startsAfterStage",
        values: { stage: "Stage 1" },
      }
    );
  });
});
