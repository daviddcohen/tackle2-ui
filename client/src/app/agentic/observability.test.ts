/**
 * Picking a stage's agent run in a run on several applications: one agent
 * run per stage per application, grouped by stage.
 */
import {
  StageAgentRun,
  defaultStageAgentRun,
  stageAgentRunFor,
  stageAgentRunsOf,
  stageApplicationCount,
  stageAttentionApplications,
  stageFailureApplication,
  testRunAgentRun,
  withApplicationAgentRuns,
  withStageAgentRuns,
} from "./observability";
import {
  ApplicationMigrationStageExecution,
  HubRef,
  PlanRun,
  RunStatus,
  StageRun,
} from "./types";

const claims: HubRef = { id: 3, name: "Claims Processing" };
const inventory: HubRef = { id: 8, name: "Inventory Service" };
const billing: HubRef = { id: 1, name: "Billing" };

const agentRun = (
  stageId: string,
  application: HubRef | undefined,
  phase: RunStatus
): StageAgentRun => ({
  name: `run-1-${stageId}-${application?.id ?? "none"}`,
  runId: "1",
  stageId,
  ...(application != null ? { application } : {}),
  phase,
  containers: ["skill-loader", "agent"],
});

describe("stageAgentRunsOf", () => {
  it("keeps one stage's agent runs, in list order", () => {
    const list = [
      agentRun("1", claims, "Succeeded"),
      agentRun("1", inventory, "Succeeded"),
      agentRun("2", claims, "Running"),
      agentRun("2", inventory, "Running"),
    ];
    expect(stageAgentRunsOf(list, "2")).toEqual([list[2], list[3]]);
    expect(stageAgentRunsOf(list, "9")).toEqual([]);
  });
});

describe("stageAgentRunFor", () => {
  const list = [
    agentRun("2", claims, "Running"),
    agentRun("2", inventory, "Running"),
  ];

  it("finds the application's agent run", () => {
    expect(stageAgentRunFor(list, 8)).toBe(list[1]);
  });

  it("finds nothing for an unknown or absent application", () => {
    expect(stageAgentRunFor(list, 99)).toBeUndefined();
    expect(stageAgentRunFor(list, undefined)).toBeUndefined();
  });
});

describe("defaultStageAgentRun", () => {
  const order = [claims, inventory, billing];

  it("picks the first one waiting for a decision over a failed one", () => {
    const list = [
      agentRun("2", claims, "Failed"),
      agentRun("2", inventory, "AwaitingApproval"),
      agentRun("2", billing, "AwaitingApproval"),
    ];
    expect(defaultStageAgentRun(list, order)).toBe(list[1]);
  });

  it("then the first failed one", () => {
    const list = [
      agentRun("2", claims, "Succeeded"),
      agentRun("2", inventory, "Running"),
      agentRun("2", billing, "Failed"),
    ];
    expect(defaultStageAgentRun(list, order)).toBe(list[2]);
  });

  it("then the first in the run's application order, whatever the list order", () => {
    const list = [
      agentRun("2", billing, "Running"),
      agentRun("2", inventory, "Running"),
      agentRun("2", claims, "Running"),
    ];
    expect(defaultStageAgentRun(list, order)).toBe(list[2]);
    // Ties in phase follow the run's order too.
    const failed = [
      agentRun("2", inventory, "Failed"),
      agentRun("2", claims, "Failed"),
    ];
    expect(defaultStageAgentRun(failed, order)).toBe(failed[1]);
  });

  it("uses the list order without the run's applications", () => {
    const list = [
      agentRun("2", inventory, "Succeeded"),
      agentRun("2", claims, "Succeeded"),
    ];
    expect(defaultStageAgentRun(list)).toBe(list[0]);
  });

  it("puts agent runs of unknown applications, or of none, last", () => {
    const list = [
      agentRun("2", undefined, "Running"),
      agentRun("2", { id: 77, name: "#77" }, "Running"),
      agentRun("2", inventory, "Running"),
    ];
    expect(defaultStageAgentRun(list, order)).toBe(list[2]);
  });

  it("is undefined for a stage without agent runs", () => {
    expect(defaultStageAgentRun([], order)).toBeUndefined();
  });
});

describe("stageFailureApplication", () => {
  const failed = (application: HubRef, failureReason: string) => ({
    ...agentRun("2", application, "Failed"),
    failureReason,
  });
  // Agent runs listed in another order than the run's applications.
  const list = [failed(inventory, "tests failed"), failed(claims, "boom")];

  it("names the application whose reason the stage shows, not the first", () => {
    expect(
      stageFailureApplication(list, "tests failed", [claims, inventory])
    ).toEqual(inventory);
  });

  it("names none when the output is another text or only one failed", () => {
    expect(
      stageFailureApplication(list, "Error: other", [claims, inventory])
    ).toBeUndefined();
    expect(
      stageFailureApplication(list, "tests failed", [inventory])
    ).toBeUndefined();
  });
});

describe("stageAttentionApplications", () => {
  const order = [claims, inventory, billing];

  it("lists the applications that wait in a stage awaiting approval, in the run's order", () => {
    const list = [
      agentRun("2", billing, "AwaitingApproval"),
      agentRun("2", claims, "AwaitingApproval"),
      agentRun("2", inventory, "Succeeded"),
    ];
    expect(
      stageAttentionApplications(list, { status: "AwaitingApproval" }, order)
    ).toEqual([claims, billing]);
  });

  it("lists the failed ones in a failed stage, and none otherwise", () => {
    const list = [
      agentRun("2", claims, "Succeeded"),
      agentRun("2", inventory, "Failed"),
      agentRun("2", undefined, "Failed"),
    ];
    expect(
      stageAttentionApplications(list, { status: "Failed" }, order)
    ).toEqual([inventory]);
    expect(
      stageAttentionApplications(list, { status: "Running" }, order)
    ).toEqual([]);
    expect(stageAttentionApplications(list, undefined, order)).toEqual([]);
  });

  it("counts an application whose agent run is gone by its own part of the stage", () => {
    // Claims failed, Inventory's AgentRun was deleted (its run failed the
    // stage with AgentRunDeleted), Billing passed.
    const list = [
      agentRun("2", claims, "Failed"),
      agentRun("2", billing, "Succeeded"),
    ];
    const stage = {
      status: "Failed" as const,
      applicationStatuses: [
        { applicationId: claims.id, status: "Failed" as const, runEnded: true },
        {
          applicationId: inventory.id,
          status: "Failed" as const,
          runEnded: true,
        },
        {
          applicationId: billing.id,
          status: "Succeeded" as const,
          runEnded: true,
        },
      ],
    };
    expect(stageAttentionApplications(list, stage, order)).toEqual([
      claims,
      inventory,
    ]);
    // With only the deleted one failed, it is still named.
    expect(
      stageAttentionApplications([agentRun("2", claims, "Succeeded")], stage, [
        inventory,
      ])
    ).toEqual([inventory]);
  });
});

describe("testRunAgentRun", () => {
  it("reads a test run as the AgentRun named by its id", () => {
    expect(
      testRunAgentRun({
        id: "code-migrator-test-x7k2p",
        name: "code-migrator-test-x7k2p",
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

  it("leaves out the application and start a run does not name", () => {
    const shown = testRunAgentRun({
      id: "9001",
      name: "Test run #1",
      agent: { id: "1", name: "Migration Proposal Agent" },
      task: "Analyze the application.",
      phase: "Pending",
    });
    expect(shown.application).toBeUndefined();
    expect(shown.startedAt).toBeUndefined();
  });
});

describe("withStageAgentRuns", () => {
  const stageRun = (stageId: string, status: RunStatus): StageRun => ({
    stageId,
    name: stageId,
    agent: { id: "agent", name: "agent" },
    instructions: "",
    requiresApproval: false,
    order: 1,
    status,
  });
  const planRun = (...stageRuns: StageRun[]): PlanRun => ({
    id: "1",
    name: "1",
    planId: "plan",
    planName: "plan",
    applications: [claims, inventory],
    status: "Failed",
    targetBranch: "main",
    startedAt: "2026-11-02T09:00:00Z",
    stageRuns,
  });
  const timed = (
    run: StageAgentRun,
    startedAt: string,
    completedAt?: string,
    failureReason?: string
  ): StageAgentRun => ({
    ...run,
    startedAt,
    ...(completedAt != null ? { completedAt } : {}),
    ...(failureReason != null ? { failureReason } : {}),
  });

  it("takes a stage's times and its first failed agent run's reason", () => {
    const run = withStageAgentRuns(
      planRun(stageRun("migrate", "Failed"), stageRun("verify", "Running")),
      [
        timed(
          agentRun("migrate", claims, "Succeeded"),
          "2026-11-02T09:05:00Z",
          "2026-11-02T09:20:00Z"
        ),
        timed(
          agentRun("migrate", inventory, "Failed"),
          "2026-11-02T09:01:00Z",
          "2026-11-02T09:30:00Z",
          "gateway refused the request"
        ),
        timed(
          agentRun("verify", claims, "Running"),
          "2026-11-02T09:31:00Z",
          "2026-11-02T09:32:00Z"
        ),
      ]
    );
    expect(run.stageRuns).toEqual([
      expect.objectContaining({
        stageId: "migrate",
        startedAt: "2026-11-02T09:01:00Z",
        completedAt: "2026-11-02T09:30:00Z",
        output: "gateway refused the request",
      }),
      // Not ended: no end time, whatever an agent run says.
      expect.objectContaining({
        stageId: "verify",
        startedAt: "2026-11-02T09:31:00Z",
      }),
    ]);
    expect(run.stageRuns[1]).not.toHaveProperty("completedAt");
  });

  it("keeps what the plan run has, and the plan run without agent runs", () => {
    const own: StageRun = {
      ...stageRun("migrate", "Failed"),
      startedAt: "2026-11-02T09:00:30Z",
      completedAt: "2026-11-02T09:10:00Z",
      output: "reported by the run",
    };
    const run = planRun(own);
    expect(
      withStageAgentRuns(run, [
        timed(
          agentRun("migrate", claims, "Failed"),
          "2026-11-02T09:01:00Z",
          "2026-11-02T09:30:00Z",
          "from the agent run"
        ),
      ]).stageRuns
    ).toEqual([own]);
    expect(withStageAgentRuns(run, [])).toBe(run);
  });

  it("gives an ended stage no end time while an application's agent run is not read", () => {
    const [stage] = withStageAgentRuns(planRun(stageRun("migrate", "Failed")), [
      // Inventory's agent run is gone (404): its end is unknown.
      timed(
        agentRun("migrate", claims, "Failed"),
        "2026-11-02T09:01:00Z",
        "2026-11-02T09:10:00Z"
      ),
    ]).stageRuns;
    expect(stage.startedAt).toBe("2026-11-02T09:01:00Z");
    expect(stage).not.toHaveProperty("completedAt");
  });

  it("ends a stage that only some applications ran when their agent runs end", () => {
    // Claims ended at an earlier stage: its run never runs this one.
    const [stage] = withStageAgentRuns(
      planRun({
        ...stageRun("verify", "Succeeded"),
        applicationStatuses: [
          { applicationId: claims.id, status: "Pending", runEnded: true },
          { applicationId: inventory.id, status: "Succeeded", runEnded: true },
        ],
      }),
      [
        timed(
          agentRun("verify", inventory, "Succeeded"),
          "2026-11-02T09:31:00Z",
          "2026-11-02T09:31:09Z"
        ),
      ]
    ).stageRuns;
    expect(stage).toMatchObject({
      startedAt: "2026-11-02T09:31:00Z",
      completedAt: "2026-11-02T09:31:09Z",
    });
  });

  it("gives no reason to a stage that did not fail", () => {
    const [stage] = withStageAgentRuns(
      planRun(stageRun("migrate", "AwaitingApproval")),
      [
        timed(
          agentRun("migrate", claims, "Failed"),
          "2026-11-02T09:01:00Z",
          undefined,
          "an earlier failure"
        ),
      ]
    ).stageRuns;
    expect(stage).not.toHaveProperty("output");
  });
});

describe("stageApplicationCount", () => {
  it("counts the applications that ran a stage or still can", () => {
    const parts = (
      ...entries: [status: RunStatus, runEnded: boolean][]
    ): Pick<StageRun, "applicationStatuses"> => ({
      applicationStatuses: entries.map(([status, runEnded], index) => ({
        applicationId: index + 1,
        status,
        runEnded,
      })),
    });
    expect(
      stageApplicationCount(
        parts(["Pending", true], ["Succeeded", true], ["Pending", false]),
        3
      )
    ).toBe(2);
    expect(stageApplicationCount(parts(["Failed", true]), 1)).toBe(1);
    // A stage that does not tell its applications apart: all of them.
    expect(stageApplicationCount({}, 3)).toBe(3);
  });
});

describe("withApplicationAgentRuns", () => {
  const stageRun = (
    stageId: string,
    name: string,
    order: number
  ): StageRun => ({
    stageId,
    name,
    agent: { id: "agent", name: "agent" },
    instructions: "",
    requiresApproval: false,
    order,
    status: "Succeeded",
  });
  const ended = (stageId: string, completedAt: string): StageAgentRun => ({
    ...agentRun(stageId, claims, "Succeeded"),
    completedAt,
  });

  it("keeps two stages of one name apart, each with its own end", () => {
    const stages: ApplicationMigrationStageExecution[] = [
      { stageName: "Review", phase: "Succeeded" },
      { stageName: "Review", phase: "Succeeded" },
    ];
    const run: PlanRun = {
      id: "1",
      name: "1",
      planId: "plan",
      planName: "plan",
      applications: [claims],
      status: "Succeeded",
      targetBranch: "main",
      startedAt: "2026-11-02T09:00:00Z",
      stageRuns: [stageRun("s1", "Review", 1), stageRun("s2", "Review", 2)],
    };
    expect(
      withApplicationAgentRuns(
        stages,
        run,
        [
          ended("s1", "2026-11-02T09:10:00Z"),
          ended("s2", "2026-11-02T09:40:00Z"),
        ],
        claims.id
      ).map((stage) => stage.completedAt)
    ).toEqual(["2026-11-02T09:10:00Z", "2026-11-02T09:40:00Z"]);
  });
});
