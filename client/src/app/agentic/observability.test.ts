/** What a plan run's agent runs tell it that its workflow run does not. */
import {
  StageAgentRun,
  testRunAgentRun,
  withStageAgentRuns,
} from "./observability";
import { HubRef, PlanRun, RunStatus, StageRun } from "./types";

const claims: HubRef = { id: 3, name: "Claims Processing" };

const RUN_NAME = "claims-plan-x7k2p";

describe("testRunAgentRun", () => {
  it("reads a test run as the AgentRun named by its id", () => {
    expect(
      testRunAgentRun({
        id: "code-migrator-test-x7k2p",
        agent: { id: "code-migrator", name: "Code Migrator" },
        application: claims,
        task: "Upgrade the service layer.",
        phase: "Running",
        startedAt: "2026-09-19T11:00:00Z",
      })
    ).toEqual({
      name: "code-migrator-test-x7k2p",
      runId: "",
      stageId: "",
      application: claims,
      phase: "Running",
      containers: ["skill-loader", "agent"],
      startedAt: "2026-09-19T11:00:00Z",
    });
  });
});

describe("withStageAgentRuns", () => {
  const stageRun = (
    stageId: string,
    status: RunStatus,
    extra: Partial<StageRun> = {}
  ): StageRun => ({
    stageId,
    name: `Stage ${stageId}`,
    agent: { id: "migrator", name: "Migrator" },
    instructions: "",
    requiresApproval: false,
    order: Number(stageId),
    status,
    ...extra,
  });

  const planRun = (stageRuns: StageRun[]): PlanRun => ({
    name: RUN_NAME,
    plan: { id: "claims-plan", name: "Claims plan" },
    application: claims,
    status: "Failed",
    createdAt: "2026-11-02T08:59:00Z",
    startedAt: "2026-11-02T09:00:00Z",
    completedAt: "2026-11-02T09:40:00Z",
    stageRuns,
  });

  const agentRun = (
    stageId: string,
    phase: RunStatus,
    times: Pick<StageAgentRun, "startedAt" | "completedAt" | "failureReason">
  ): StageAgentRun => ({
    name: `${RUN_NAME}-${stageId}`,
    runId: RUN_NAME,
    stageId,
    application: claims,
    phase,
    containers: ["skill-loader", "agent"],
    ...times,
  });

  it("takes each stage's start and end, and a failed stage's reason, from its agent run", () => {
    const run = planRun([
      stageRun("1", "Succeeded"),
      stageRun("2", "Failed"),
      stageRun("3", "Pending"),
    ]);
    const shown = withStageAgentRuns(run, [
      agentRun("1", "Succeeded", {
        startedAt: "2026-11-02T09:00:00Z",
        completedAt: "2026-11-02T09:20:00Z",
      }),
      agentRun("2", "Failed", {
        startedAt: "2026-11-02T09:21:00Z",
        completedAt: "2026-11-02T09:40:00Z",
        failureReason: "The build does not compile.",
      }),
    ]);
    expect(shown.stageRuns[0]).toEqual({
      ...run.stageRuns[0],
      startedAt: "2026-11-02T09:00:00Z",
      completedAt: "2026-11-02T09:20:00Z",
    });
    expect(shown.stageRuns[1]).toEqual({
      ...run.stageRuns[1],
      startedAt: "2026-11-02T09:21:00Z",
      completedAt: "2026-11-02T09:40:00Z",
      output: "The build does not compile.",
    });
    // A stage without an agent run is the same object.
    expect(shown.stageRuns[2]).toBe(run.stageRuns[2]);
    // The plan run's own facts stay.
    expect(shown.status).toBe("Failed");
    expect(shown.name).toBe(RUN_NAME);
  });

  it("keeps what the plan run has, and the run itself without agent runs", () => {
    const run = planRun([
      stageRun("1", "Failed", {
        startedAt: "2026-11-02T09:01:00Z",
        completedAt: "2026-11-02T09:30:00Z",
        output: "Stage reason.",
      }),
    ]);
    expect(
      withStageAgentRuns(run, [
        agentRun("1", "Failed", {
          startedAt: "2026-11-02T09:00:00Z",
          completedAt: "2026-11-02T09:40:00Z",
          failureReason: "Agent reason.",
        }),
      ]).stageRuns[0]
    ).toEqual(run.stageRuns[0]);
    expect(withStageAgentRuns(run, [])).toBe(run);
  });
});
