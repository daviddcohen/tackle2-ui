import type { AgentRun, Condition } from "@app/api/agentic/contract";
import type {
  MigrationPathResource,
  ProposedWorkflowRun,
  ProposedWorkflowRunStageStatus,
} from "@app/api/agentic/proposed";

import { withStageAgentRuns } from "../observability";

import {
  PLAN_RUN_LABEL,
  aggregateStatus,
  newPlanRunToken,
  toPlanRun,
  toPlanRunBatches,
  toPlanRunGroups,
  toPlanRunId,
  toStageAgentRuns,
} from "./index";

const workflowRun = (
  name: string,
  applicationId: number,
  {
    batch,
    phase = "Running",
    startTime,
    completionTime,
    stages = [],
    displayName,
    conditions,
  }: {
    batch?: string;
    phase?: NonNullable<ProposedWorkflowRun["status"]>["phase"];
    startTime?: string;
    completionTime?: string;
    stages?: ProposedWorkflowRunStageStatus[];
    displayName?: string;
    conditions?: Condition[];
  } = {}
): ProposedWorkflowRun => ({
  metadata: {
    name,
    creationTimestamp: "2026-11-02T09:00:00Z",
    labels: {
      "konveyor.io/application": String(applicationId),
      ...(batch != null ? { [PLAN_RUN_LABEL]: batch } : {}),
    },
  },
  spec: {
    workflowRef: "migrate-app",
    env: [
      { name: "APP_ID", value: String(applicationId) },
      { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
    ],
  },
  status: {
    phase,
    startTime,
    completionTime,
    stages,
    displayName,
    ...(conditions != null ? { conditions } : {}),
  },
});

const stage = (
  name: string,
  phase: ProposedWorkflowRunStageStatus["phase"],
  extra: Partial<ProposedWorkflowRunStageStatus> = {}
): ProposedWorkflowRunStageStatus => ({
  name,
  phase,
  agentRef: "migrate",
  instructions: "Apply the changes.",
  ...extra,
});

describe("plan run batches", () => {
  it("takes the batch label as the plan run id, else the workflow run name", () => {
    expect(toPlanRunId(workflowRun("r-12", 12, { batch: "r" }))).toBe("r");
    expect(toPlanRunId(workflowRun("outside", 12))).toBe("outside");
  });

  it("groups workflow runs by batch in list order", () => {
    const runs = [
      workflowRun("a-1", 1, { batch: "a" }),
      workflowRun("b-1", 1, { batch: "b" }),
      workflowRun("outside", 3),
      workflowRun("a-2", 2, { batch: "a" }),
    ];
    expect(
      toPlanRunBatches(runs).map((batch) =>
        batch.map(({ metadata }) => metadata.name)
      )
    ).toEqual([["a-1", "a-2"], ["b-1"], ["outside"]]);
  });

  it.each([
    [[], "Pending"],
    [["Succeeded", "AwaitingApproval", "Running"], "AwaitingApproval"],
    [["Succeeded", "Running"], "Running"],
    [["Pending", "Pending"], "Pending"],
    [["Succeeded", "Pending"], "Running"],
    [["Failed", "Running"], "Running"],
    [["Failed", "Pending"], "Running"],
    [["Succeeded", "Failed"], "Failed"],
    [["Succeeded", "Succeeded"], "Succeeded"],
  ] as const)("aggregates %j as %s", (statuses, expected) => {
    expect(aggregateStatus(statuses)).toBe(expected);
  });
});

describe("AgentWorkflowRun batch -> Plan run", () => {
  const failedRun: AgentRun = {
    metadata: { name: "r-2-migrate" },
    spec: { agentRef: "migrate" },
    status: {
      phase: "Failed",
      terminationData: {
        outcome: "error",
        stopReason: "gateway refused the request",
      },
    },
  };
  const batch = [
    workflowRun("r-1", 1, {
      batch: "r",
      phase: "Succeeded",
      startTime: "2026-11-02T09:10:00Z",
      completionTime: "2026-11-02T09:30:00Z",
      stages: [
        stage("migrate", "Succeeded", {
          agentRunName: "r-1-migrate",
          startTime: "2026-11-02T09:10:05Z",
          completionTime: "2026-11-02T09:29:00Z",
          commits: [{ hash: "abc123", message: "Move to Quarkus" }],
        }),
      ],
    }),
    workflowRun("r-2", 2, {
      batch: "r",
      phase: "Failed",
      startTime: "2026-11-02T09:05:00Z",
      completionTime: "2026-11-02T09:40:00Z",
      stages: [
        stage("migrate", "Failed", {
          agentRunName: "r-2-migrate",
          startTime: "2026-11-02T09:05:05Z",
          completionTime: "2026-11-02T09:39:00Z",
        }),
      ],
    }),
  ];

  it("aggregates the applications' statuses, times and commits", () => {
    const applicationNames = new Map([
      [1, "Inventory"],
      [2, "Billing"],
    ]);
    // The failure reason comes from the failed stage's AgentRun, read apart.
    const run = withStageAgentRuns(
      toPlanRun(batch, { applicationNames }),
      toStageAgentRuns(batch, new Map([["r-2-migrate", failedRun]]), {
        applicationNames,
      })
    );
    expect(run).toMatchObject({
      id: "r",
      name: "r",
      planId: "migrate-app",
      applications: [
        { id: 1, name: "Inventory" },
        { id: 2, name: "Billing" },
      ],
      status: "Failed",
      targetBranch: "konveyor/migration-1",
      startedAt: "2026-11-02T09:05:00Z",
      completedAt: "2026-11-02T09:40:00Z",
    });
    expect(run.stageRuns).toEqual([
      {
        stageId: "migrate",
        name: "migrate",
        agent: { id: "migrate", name: "migrate" },
        instructions: "Apply the changes.",
        requiresApproval: false,
        order: 1,
        status: "Failed",
        startedAt: "2026-11-02T09:05:05Z",
        completedAt: "2026-11-02T09:39:00Z",
        output: "gateway refused the request",
        commits: [
          {
            hash: "abc123",
            message: "Move to Quarkus",
            stageName: "migrate",
            application: { id: 1, name: "Inventory" },
          },
        ],
        applicationStatuses: [
          { applicationId: 1, status: "Succeeded", runEnded: true },
          { applicationId: 2, status: "Failed", runEnded: true },
        ],
      },
    ]);
  });

  it.each([
    // [application 2's run, its stage 2, stage 2 of the plan run]
    ["Failed", "Failed", "Failed"],
    ["Running", "Running", "Running"],
    ["Running", "Pending", "Pending"],
    ["Succeeded", "Succeeded", "Succeeded"],
  ] as const)(
    "leaves out a stage an ended run never started: application 2's run %s, its stage %s, the stage %s",
    (secondRun, secondStage, expected) => {
      // Application 1 failed at stage 1, so its stage 2 never runs.
      const run = toPlanRun([
        workflowRun("r-1", 1, {
          batch: "r",
          phase: "Failed",
          stages: [stage("prepare", "Failed"), stage("migrate", "Pending")],
        }),
        workflowRun("r-2", 2, {
          batch: "r",
          phase: secondRun,
          stages: [
            stage("prepare", "Succeeded"),
            stage("migrate", secondStage),
          ],
        }),
      ]);
      expect(run.stageRuns.map((stageRun) => stageRun.status)).toEqual([
        "Failed",
        expected,
      ]);
      // Each application keeps its own part: application 1 never runs the
      // stage, which its ended run says.
      expect(run.stageRuns[1].applicationStatuses).toEqual([
        { applicationId: 1, status: "Pending", runEnded: true },
        {
          applicationId: 2,
          status: secondStage,
          runEnded: secondRun !== "Running",
        },
      ]);
    }
  );

  it("keeps a stage Pending when no application's ended run started it", () => {
    const run = toPlanRun([
      workflowRun("r-1", 1, {
        batch: "r",
        phase: "Failed",
        stages: [stage("prepare", "Failed"), stage("migrate", "Pending")],
      }),
      workflowRun("r-2", 2, {
        batch: "r",
        phase: "Failed",
        stages: [stage("prepare", "Failed")],
      }),
    ]);
    expect(run.status).toBe("Failed");
    expect(run.stageRuns[1].status).toBe("Pending");
  });

  it("says a Pending stage whose AgentRun exists is starting, while its run goes on", () => {
    const waiting = (phase: "Running" | "Failed") =>
      workflowRun("r-1", 1, {
        batch: "r",
        phase,
        stages: [
          stage("prepare", "Pending", { agentRunName: "r-1-prepare" }),
          stage("migrate", "Pending"),
        ],
      });
    const run = toPlanRun([waiting("Running")]);
    expect(run.stageRuns[0]).toMatchObject({
      status: "Pending",
      starting: true,
    });
    expect(run.stageRuns[1]).not.toHaveProperty("starting");
    // A run that ended (its plan deleted, for one) never starts it.
    expect(toPlanRun([waiting("Failed")]).stageRuns[0]).not.toHaveProperty(
      "starting"
    );
  });

  it("says why a started run is held, and why a run failed when no stage does", () => {
    const notReady: Condition = {
      type: "Ready",
      status: "False",
      reason: "WorkflowNotReady",
      message: 'AgentWorkflow "migrate-app" is not Ready',
    };
    const held = toPlanRun([
      workflowRun("r-1", 1, {
        batch: "r",
        phase: "Running",
        startTime: "2026-11-02T09:10:00Z",
        stages: [stage("prepare", "Running", { agentRunName: "r-1-prepare" })],
        conditions: [notReady],
      }),
    ]);
    expect(held).toMatchObject({
      status: "Running",
      heldReason: 'AgentWorkflow "migrate-app" is not Ready',
    });
    expect(held).not.toHaveProperty("failureReason");

    // Its plan deleted mid-stage: the run fails with its stage left Running.
    const failed = toPlanRun([
      workflowRun("r-1", 1, {
        batch: "r",
        phase: "Failed",
        startTime: "2026-11-02T09:10:00Z",
        completionTime: "2026-11-02T09:20:00Z",
        stages: [
          stage("prepare", "Running", { agentRunName: "r-1-prepare" }),
          stage("migrate", "Pending"),
        ],
        conditions: [
          {
            ...notReady,
            reason: "WorkflowNotFound",
            message: 'AgentWorkflow "migrate-app" not found',
          },
        ],
      }),
    ]);
    expect(failed).toMatchObject({
      status: "Failed",
      failureReason: 'AgentWorkflow "migrate-app" not found',
    });
    expect(failed).not.toHaveProperty("heldReason");
    // The stage it was in ends with it; the next never runs.
    expect(failed.stageRuns.map((stageRun) => stageRun.status)).toEqual([
      "Failed",
      "Pending",
    ]);
  });

  it("gives each application's part the hold of its own run, on the stage it is held at", () => {
    // Application 1's stage 2 AgentRun could not be created; application 2
    // runs stage 2.
    const notCreated: Condition = {
      type: "Ready",
      status: "False",
      reason: "AgentRunCreationFailed",
      message:
        'Failed to create AgentRun for stage "migrate": admission webhook denied the request',
    };
    const run = toPlanRun([
      workflowRun("r-1", 1, {
        batch: "r",
        phase: "Running",
        startTime: "2026-11-02T09:10:00Z",
        stages: [
          stage("prepare", "Succeeded", { agentRunName: "r-1-prepare" }),
          stage("migrate", "Pending"),
        ],
        conditions: [notCreated],
      }),
      workflowRun("r-2", 2, {
        batch: "r",
        phase: "Running",
        startTime: "2026-11-02T09:10:00Z",
        stages: [
          stage("prepare", "Succeeded", { agentRunName: "r-2-prepare" }),
          stage("migrate", "Running", { agentRunName: "r-2-migrate" }),
        ],
      }),
    ]);
    expect(run.heldReason).toBe(notCreated.message);
    expect(run.stageRuns[0].applicationStatuses).toEqual([
      { applicationId: 1, status: "Succeeded", runEnded: false },
      { applicationId: 2, status: "Succeeded", runEnded: false },
    ]);
    expect(run.stageRuns[1].applicationStatuses).toEqual([
      {
        applicationId: 1,
        status: "Pending",
        runEnded: false,
        heldReason: notCreated.message,
      },
      { applicationId: 2, status: "Running", runEnded: false },
    ]);
  });

  it("says a run none of whose workflow runs started has not started, until it ends", () => {
    const waiting = (startTime?: string) =>
      toPlanRun([
        workflowRun("r-1", 1, { batch: "r", phase: "Pending" }),
        workflowRun("r-2", 2, { batch: "r", phase: "Pending", startTime }),
      ]);
    expect(waiting()).toMatchObject({ status: "Pending", notStarted: true });
    expect(waiting("2026-11-02T09:10:00Z")).not.toHaveProperty("notStarted");
    // A run that never started and failed (its plan deleted) holds nothing.
    expect(
      toPlanRun([workflowRun("r-1", 1, { batch: "r", phase: "Failed" })])
    ).not.toHaveProperty("notStarted");
  });

  it("names the plan run by the Hub's display name, else by its id", () => {
    expect(
      toPlanRun([
        workflowRun("r-1", 1, { batch: "r" }),
        workflowRun("r-2", 2, { batch: "r", displayName: " Run #4 " }),
      ]).name
    ).toBe("Run #4");
  });

  it("awaits approval only while the stage decision is read", () => {
    const awaiting = [
      workflowRun("r-1", 1, {
        batch: "r",
        stages: [
          stage("migrate", "Running", {
            awaitingDecision: { since: "2026-11-02T09:12:00Z" },
          }),
        ],
      }),
    ];
    const on = toPlanRun(awaiting, { stageApproval: true });
    expect(on.status).toBe("AwaitingApproval");
    expect(on.stageRuns[0]).toMatchObject({
      status: "AwaitingApproval",
      awaitingSince: "2026-11-02T09:12:00Z",
    });
    const off = toPlanRun(awaiting);
    expect(off.status).toBe("Running");
    expect(off.stageRuns[0].status).toBe("Running");
    expect(off.stageRuns[0]).not.toHaveProperty("awaitingSince");
  });
});

describe("stage agent runs of a batch", () => {
  it("names each application's AgentRun with its live session messages", () => {
    const agentRun: AgentRun = {
      metadata: {
        name: "r-1-migrate",
        labels: { "konveyor.io/application": "1" },
      },
      spec: { agentRef: "migrate" },
      status: { phase: "Running", sandboxName: "r-1-migrate-pod" },
    };
    const messages = [
      { role: "agent" as const, content: "Starting", timestamp: "t1" },
    ];
    const runs = toStageAgentRuns(
      [
        workflowRun("r-1", 1, {
          batch: "r",
          stages: [
            stage("migrate", "Running", {
              agentRunName: "r-1-migrate",
              sessionMessages: messages,
            }),
          ],
        }),
        workflowRun("r-2", 2, {
          batch: "r",
          stages: [stage("migrate", "Pending")],
        }),
      ],
      new Map([["r-1-migrate", agentRun]])
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      name: "r-1-migrate",
      runId: "r",
      stageId: "migrate",
      application: { id: 1 },
      phase: "Running",
      podName: "r-1-migrate-pod",
      liveMessages: messages,
    });
  });

  it("gives a waiting AgentRun's reason", () => {
    const message =
      'Waiting for sandbox pod "r-1-migrate" to run (unschedulable: 0/1 nodes are available: 1 node(s) were unschedulable.)';
    const waiting: AgentRun = {
      metadata: { name: "r-1-migrate" },
      spec: { agentRef: "migrate" },
      status: {
        phase: "Pending",
        sandboxName: "r-1-migrate",
        conditions: [
          {
            type: "Succeeded",
            status: "Unknown",
            reason: "PodNotRunning",
            message,
          },
        ],
      },
    };
    const [run] = toStageAgentRuns(
      [
        workflowRun("r-1", 1, {
          batch: "r",
          stages: [
            stage("migrate", "Pending", { agentRunName: "r-1-migrate" }),
          ],
        }),
      ],
      new Map([["r-1-migrate", waiting]])
    );
    expect(run).toMatchObject({ phase: "Pending", waitingReason: message });
    expect(run).not.toHaveProperty("startedAt");
  });

  it("takes the AgentRun's own end while the stage stays Running", () => {
    // A run held because its plan turned not Ready: the controller stops
    // copying the AgentRun's phase, so the stage reads Running for good.
    const ended: AgentRun = {
      metadata: { name: "r-1-migrate" },
      spec: { agentRef: "migrate" },
      status: {
        phase: "Succeeded",
        startTime: "2026-11-02T09:10:00Z",
        completionTime: "2026-11-02T09:20:00Z",
      },
    };
    const held = workflowRun("r-1", 1, {
      batch: "r",
      stages: [stage("migrate", "Running", { agentRunName: "r-1-migrate" })],
    });
    const [run] = toStageAgentRuns([held], new Map([["r-1-migrate", ended]]));
    expect(run).toMatchObject({
      phase: "Succeeded",
      completedAt: "2026-11-02T09:20:00Z",
    });

    // A stage waiting for a decision keeps its status over the AgentRun's.
    const awaiting = workflowRun("r-1", 1, {
      batch: "r",
      stages: [
        stage("migrate", "Running", {
          agentRunName: "r-1-migrate",
          awaitingDecision: { since: "2026-11-02T09:20:00Z" },
        }),
      ],
    });
    expect(
      toStageAgentRuns([awaiting], new Map([["r-1-migrate", ended]]), {
        stageApproval: true,
      })[0].phase
    ).toBe("AwaitingApproval");
  });
});

describe("starting application migrations", () => {
  const path = (
    profileId: number,
    workflow: string | undefined,
    applicationIds: number[]
  ): MigrationPathResource => ({
    archetype: { id: 2, name: "Java EE" },
    targetProfile: { id: profileId, name: `Profile ${profileId}` },
    ...(workflow != null ? { workflow } : {}),
    applications: applicationIds.map((id) => ({ id, name: `App ${id}` })),
  });

  it("makes a plan run token that stays a resource name with an application id", () => {
    expect(newPlanRunToken("Migrate App!", 1764420000000, () => 0.5)).toBe(
      "migrate-app-mika416oi0"
    );
    expect(newPlanRunToken("", 0, () => 0)).toBe("run-000");
  });

  it("runs a single plan without target profiles when the paths are not read", () => {
    expect(
      toPlanRunGroups({
        applicationIds: [1, 2],
        planSelection: "single",
        planId: "migrate-app",
        targetBranch: "b",
      })
    ).toEqual({
      groups: [
        {
          planId: "migrate-app",
          applications: [{ applicationId: 1 }, { applicationId: 2 }],
        },
      ],
    });
  });

  it("refuses the recommended plan when the paths are not read", () => {
    expect(
      toPlanRunGroups({
        applicationIds: [1],
        planSelection: "recommended",
        targetBranch: "b",
      })
    ).toEqual({ blocked: { kind: "noPlan", applicationId: 1 } });
  });

  it("groups the recommended plans by plan, picks first", () => {
    const paths = [
      path(3, "to-quarkus", [1, 2]),
      path(4, "to-jakarta", [2, 3]),
      path(5, undefined, [3]),
    ];
    expect(
      toPlanRunGroups(
        {
          applicationIds: [1, 2, 3],
          planSelection: "recommended",
          targetBranch: "b",
          targetProfiles: [
            { application: { id: 2 }, targetProfile: { id: 4 } },
          ],
        },
        paths
      )
    ).toEqual({
      groups: [
        {
          planId: "to-quarkus",
          applications: [
            { applicationId: 1, targetProfile: { id: 3, archetypeId: 2 } },
          ],
        },
        {
          planId: "to-jakarta",
          applications: [
            { applicationId: 2, targetProfile: { id: 4, archetypeId: 2 } },
            { applicationId: 3, targetProfile: { id: 4, archetypeId: 2 } },
          ],
        },
      ],
    });
  });

  it("needs a pick when an application has several runnable paths", () => {
    const paths = [path(3, "to-quarkus", [1]), path(4, "to-jakarta", [1])];
    expect(
      toPlanRunGroups(
        {
          applicationIds: [1],
          planSelection: "recommended",
          targetBranch: "b",
        },
        paths
      )
    ).toEqual({ blocked: { kind: "needsPick", applicationId: 1 } });
    expect(
      toPlanRunGroups(
        {
          applicationIds: [1],
          planSelection: "single",
          planId: "to-quarkus",
          targetBranch: "b",
        },
        [...paths, path(5, "to-quarkus", [1])]
      )
    ).toEqual({ blocked: { kind: "needsPick", applicationId: 1 } });
  });

  it("runs a single plan on the application's path using it, else on none", () => {
    const paths = [path(3, "to-quarkus", [1]), path(4, "to-jakarta", [2])];
    expect(
      toPlanRunGroups(
        {
          applicationIds: [1, 2],
          planSelection: "single",
          planId: "to-quarkus",
          targetBranch: "b",
          targetProfiles: [{ application: { id: 2 }, targetProfile: null }],
        },
        paths
      )
    ).toEqual({
      groups: [
        {
          planId: "to-quarkus",
          applications: [
            { applicationId: 1, targetProfile: { id: 3, archetypeId: 2 } },
            { applicationId: 2, targetProfile: null },
          ],
        },
      ],
    });
  });
});
