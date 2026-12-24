import type { AgentRun, Condition } from "@app/api/agentic/contract";
import type {
  ProposedWorkflowRun,
  ProposedWorkflowRunStageStatus,
} from "@app/api/agentic/proposed";

import { isActivePlanRun } from "../projection";

import {
  START_LABEL,
  toPlanRun,
  toStageAgentRuns,
  toWorkflowRunCreate,
} from "./index";

const workflowRun = (
  name: string,
  applicationId: number,
  {
    startLabel,
    phase = "Running",
    startTime,
    completionTime,
    stages = [],
    conditions,
    spec,
  }: {
    startLabel?: string;
    phase?: NonNullable<ProposedWorkflowRun["status"]>["phase"];
    startTime?: string;
    completionTime?: string;
    stages?: ProposedWorkflowRunStageStatus[];
    conditions?: Condition[];
    spec?: Partial<ProposedWorkflowRun["spec"]>;
  } = {}
): ProposedWorkflowRun => ({
  metadata: {
    name,
    creationTimestamp: "2026-11-02T09:00:00Z",
    labels: {
      "konveyor.io/application": String(applicationId),
      ...(startLabel != null ? { [START_LABEL]: startLabel } : {}),
    },
  },
  spec: {
    workflowRef: "migrate-app",
    env: [
      { name: "APP_ID", value: String(applicationId) },
      { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
    ],
    ...spec,
  },
  status: {
    phase,
    startTime,
    completionTime,
    stages,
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

const notReady: Condition = {
  type: "Ready",
  status: "False",
  reason: "WorkflowNotReady",
  message: 'AgentWorkflow "migrate-app" is not Ready',
};

const ready = (reason: string, message: string): Condition => ({
  type: "Ready",
  status: "False",
  reason,
  message,
});

describe("AgentWorkflowRun -> Plan run", () => {
  const applicationNames = new Map([
    [1, "Inventory"],
    [2, "Billing"],
    [3, "Orders"],
  ]);

  it("reads a plan run from its own workflow run only", () => {
    const inventory = toPlanRun(
      workflowRun("migrate-app-x7k2p", 1, {
        startLabel: "20261102-090000-ab12",
        phase: "Succeeded",
        startTime: "2026-11-02T09:10:00Z",
        completionTime: "2026-11-02T09:30:00Z",
        stages: [
          stage("prepare", "Succeeded", {
            agentRunName: "r-1-prepare",
            startTime: "2026-11-02T09:10:05Z",
            completionTime: "2026-11-02T09:15:00Z",
            execution: { askUser: true },
          }),
          stage("migrate", "Succeeded", {
            agentRunName: "r-1-migrate",
            startTime: "2026-11-02T09:15:05Z",
            completionTime: "2026-11-02T09:29:00Z",
            commits: [{ hash: "abc123", message: "Move to Quarkus" }],
          }),
        ],
      }),
      {
        applicationNames,
        planNames: new Map([["migrate-app", "Migrate app"]]),
      }
    );
    expect(inventory).toEqual({
      name: "migrate-app-x7k2p",
      plan: { id: "migrate-app", name: "Migrate app" },
      application: { id: 1, name: "Inventory" },
      status: "Succeeded",
      targetBranch: "konveyor/migration-1",
      createdAt: "2026-11-02T09:00:00Z",
      startedAt: "2026-11-02T09:10:00Z",
      completedAt: "2026-11-02T09:30:00Z",
      startLabel: "20261102-090000-ab12",
      stageRuns: [
        {
          stageId: "prepare",
          name: "prepare",
          agent: { id: "migrate", name: "migrate" },
          instructions: "Apply the changes.",
          requiresApproval: false,
          asksQuestions: true,
          order: 1,
          status: "Succeeded",
          startedAt: "2026-11-02T09:10:05Z",
          completedAt: "2026-11-02T09:15:00Z",
        },
        {
          stageId: "migrate",
          name: "migrate",
          agent: { id: "migrate", name: "migrate" },
          instructions: "Apply the changes.",
          requiresApproval: false,
          order: 2,
          status: "Succeeded",
          startedAt: "2026-11-02T09:15:05Z",
          completedAt: "2026-11-02T09:29:00Z",
          commits: [
            {
              hash: "abc123",
              message: "Move to Quarkus",
              stageName: "migrate",
            },
          ],
        },
      ],
    });

    const billing = toPlanRun(
      workflowRun("migrate-app-b4m9q", 2, {
        phase: "Failed",
        conditions: [
          ready(
            "StageFailed",
            'Stage "prepare" did not succeed: gateway refused the request'
          ),
        ],
      }),
      { applicationNames }
    );
    // The controller's reason. Without plan names, the plan is its id.
    expect(billing).toMatchObject({
      name: "migrate-app-b4m9q",
      plan: { id: "migrate-app", name: "migrate-app" },
      application: { id: 2, name: "Billing" },
      status: "Failed",
      failureReason:
        'Stage "prepare" did not succeed: gateway refused the request',
    });
  });

  it("says a Pending stage whose AgentRun exists is starting, while its run goes on", () => {
    const waiting = (phase: "Running" | "Failed") =>
      toPlanRun(
        workflowRun("r-1", 1, {
          phase,
          stages: [
            stage("prepare", "Pending", { agentRunName: "r-1-prepare" }),
            stage("migrate", "Pending"),
          ],
        })
      );
    const run = waiting("Running");
    expect(run.stageRuns[0]).toMatchObject({
      status: "Pending",
      starting: true,
    });
    expect(run.stageRuns[1].starting).toBeUndefined();
    // A run that ended (its plan deleted, for one) never starts it.
    expect(waiting("Failed").stageRuns[0].starting).toBeUndefined();
  });

  it("gives each run its own reason to wait, to be held or to have failed", () => {
    const notCreated = ready(
      "AgentRunCreationFailed",
      'Failed to create AgentRun for stage "migrate": admission webhook denied the request'
    );
    const [waiting, held, running] = [
      // Waits for its plan, not started.
      workflowRun("r-1", 1, { phase: "Pending", conditions: [notReady] }),
      // Held: its stage 2 AgentRun could not be created.
      workflowRun("r-2", 2, {
        phase: "Running",
        startTime: "2026-11-02T09:10:00Z",
        stages: [stage("prepare", "Succeeded"), stage("migrate", "Pending")],
        conditions: [notCreated],
      }),
      // Runs on, with nothing to explain.
      workflowRun("r-3", 3, {
        phase: "Running",
        startTime: "2026-11-02T09:10:00Z",
        stages: [stage("prepare", "Succeeded"), stage("migrate", "Running")],
        conditions: [ready("StageRunning", 'Stage "migrate" is running')],
      }),
    ].map((run) => toPlanRun(run, { applicationNames }));
    expect(waiting).toMatchObject({
      status: "Pending",
      waitingReason: notReady.message,
    });
    expect(waiting.heldReason).toBeUndefined();
    expect(held).toMatchObject({
      status: "Running",
      heldReason: notCreated.message,
    });
    expect(held.waitingReason).toBeUndefined();
    expect(running.waitingReason).toBeUndefined();
    expect(running.heldReason).toBeUndefined();
  });

  it("reads the stages of a run not reported yet from its workflow, as Pending", () => {
    const workflows = new Map([
      [
        "migrate-app",
        {
          metadata: { name: "migrate-app" },
          spec: {
            stages: [
              {
                name: "prepare",
                displayName: "Prepare",
                agentRef: "migrate",
                execution: { mode: "approve" as const },
              },
            ],
          },
        },
      ],
    ]);
    const run = toPlanRun(workflowRun("r-1", 1, { phase: "Pending" }), {
      workflows,
      agentNames: new Map([["migrate", "Migrator"]]),
    });
    expect(run.stageRuns).toEqual([
      {
        stageId: "prepare",
        name: "Prepare",
        agent: { id: "migrate", name: "Migrator" },
        instructions: "",
        requiresApproval: true,
        order: 1,
        status: "Pending",
      },
    ]);
  });

  it("reads the run's exclusions, by their SkillCard names", () => {
    const { excludedSkills } = toPlanRun(
      workflowRun("r-1", 1, {
        spec: { skills: { exclude: [{ ref: "logging" }, { ref: "audit" }] } },
      })
    );
    expect(excludedSkills).toEqual([
      { id: "audit", name: "audit" },
      { id: "logging", name: "logging" },
    ]);
  });

  it("reads a stage's null commits as none pushed, and absent ones as not reported", () => {
    const none = null as unknown as [];
    const [pushedNone, notReported] = toPlanRun(
      workflowRun("r-1", 1, {
        stages: [
          { ...stage("assess", "Succeeded"), commits: none },
          stage("migrate", "Succeeded"),
        ],
      })
    ).stageRuns;
    expect(pushedNone.commits).toEqual([]);
    expect(notReported.commits).toBeUndefined();
  });

  it("reads its application from the label, else env APP_ID, and leaves it out when neither names one", () => {
    const labelled = workflowRun("r-1", 1);
    labelled.spec.env = [];
    expect(toPlanRun(labelled, { applicationNames }).application).toEqual({
      id: 1,
      name: "Inventory",
    });

    const fromEnv = workflowRun("r-2", 2);
    fromEnv.metadata.labels = {};
    // Without a name, `#id`.
    expect(toPlanRun(fromEnv).application).toEqual({ id: 2, name: "#2" });

    const neither = workflowRun("r-x", 0, { phase: "Failed" });
    neither.metadata.labels = { [START_LABEL]: "20261102-090000-ab12" };
    neither.spec.env = [];
    const run = toPlanRun(neither);
    expect(run.application).toBeUndefined();
    expect(run.targetBranch).toBeUndefined();
    expect(run).toMatchObject({
      name: "r-x",
      status: "Failed",
      startLabel: "20261102-090000-ab12",
    });
  });

  it("reads a missing phase as Pending, and one it does not know as it is, not ended", () => {
    const created = workflowRun("r-1", 1);
    delete created.status;
    expect(toPlanRun(created).status).toBe("Pending");
    // A phase a later controller may add.
    const paused = toPlanRun(
      workflowRun("r-2", 2, {
        phase: "Paused" as "Running",
        stages: [stage("migrate", "Running")],
      })
    );
    expect(paused.status).toBe("Paused");
    expect(isActivePlanRun(paused)).toBe(true);
    expect(paused.stageRuns[0].status).toBe("Running");
  });

  it("shows a waiting stage as AwaitingApproval only with `stageApproval`", () => {
    const awaiting = workflowRun("r-1", 1, {
      stages: [
        stage("migrate", "Running", {
          awaitingDecision: { since: "2026-11-02T09:12:00Z" },
        }),
      ],
    });
    const on = toPlanRun(awaiting, { stageApproval: true });
    expect(on.status).toBe("AwaitingApproval");
    expect(on.stageRuns[0]).toMatchObject({
      status: "AwaitingApproval",
      awaitingSince: "2026-11-02T09:12:00Z",
    });
    const off = toPlanRun(awaiting);
    expect(off.status).toBe("Running");
    expect(off.stageRuns[0].status).toBe("Running");
    expect(off.stageRuns[0].awaitingSince).toBeUndefined();
  });
});

describe("stage agent runs of a plan run", () => {
  const failedRun: AgentRun = {
    metadata: { name: "r-2-migrate" },
    spec: { agentRef: "migrate" },
    status: {
      phase: "Failed",
      startTime: "2026-11-02T09:05:05Z",
      completionTime: "2026-11-02T09:39:00Z",
      terminationData: {
        outcome: "error",
        stopReason: "gateway refused the request",
      },
    },
  };

  it("reads the workflow run's own stage AgentRuns, in stage order, named by the run", () => {
    const succeeded = (name: string): AgentRun => ({
      metadata: { name },
      spec: { agentRef: "migrate" },
      status: { phase: "Succeeded" },
    });
    const runs = toStageAgentRuns(
      workflowRun("r-2", 2, {
        stages: [
          stage("prepare", "Succeeded", { agentRunName: "r-2-prepare" }),
          stage("migrate", "Failed", { agentRunName: "r-2-migrate" }),
        ],
      }),
      new Map([
        // Another run's AgentRun is not this run's.
        ["r-1-prepare", succeeded("r-1-prepare")],
        ["r-2-prepare", succeeded("r-2-prepare")],
        ["r-2-migrate", failedRun],
      ])
    );
    expect(runs.map(({ name, stageId }) => [name, stageId])).toEqual([
      ["r-2-prepare", "prepare"],
      ["r-2-migrate", "migrate"],
    ]);
    expect(runs.every(({ runId }) => runId === "r-2")).toBe(true);
    expect(runs[1]).toMatchObject({
      phase: "Failed",
      failureReason: "gateway refused the request",
    });
  });
});

describe("a plan run's target profile", () => {
  const read = (spec: Partial<ProposedWorkflowRun["spec"]>) =>
    toPlanRun(workflowRun("migrate-app-x7k2p", 1, { spec }));

  it("reads the target profile and archetype its start sent", () => {
    const run = read({
      targetProfile: { id: 11, name: "Quarkus 3.x" },
      archetype: { id: 1, name: "Java EE Application" },
    });
    expect(run.targetProfile).toEqual({ id: 11, name: "Quarkus 3.x" });
    expect(run.archetype).toEqual({ id: 1, name: "Java EE Application" });
  });
});

describe("plan run create", () => {
  const start = {
    workflowRef: "migrate-app",
    applicationId: 12,
    targetBranch: "konveyor/migration-1",
  };

  it("sends the name prefix, the application and the branch, and a start label only when given one", () => {
    const run = toWorkflowRunCreate(start);
    // The server completes the name.
    expect(run.metadata.generateName).toBe("migrate-app-");
    expect(run.metadata).not.toHaveProperty("name");
    expect(run.metadata.labels).toEqual({ "konveyor.io/application": "12" });
    expect(run.spec).toEqual({
      workflowRef: "migrate-app",
      env: [
        { name: "APP_ID", value: "12" },
        { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
      ],
    });
    expect(
      toWorkflowRunCreate({ ...start, startLabel: "20261207-223015-ab12" })
        .metadata.labels
    ).toMatchObject({ [START_LABEL]: "20261207-223015-ab12" });
  });

  it("adds the gateway, params and exclusions it is given, exclusions only where allowed", () => {
    const full = {
      ...start,
      gateway: "granite",
      params: { depth: "2" },
      excludedSkills: ["logging"],
    };
    expect(toWorkflowRunCreate(full).spec).toMatchObject({
      gateway: "granite",
      params: [{ name: "depth", value: "2" }],
    });
    expect(toWorkflowRunCreate(full).spec.skills).toBeUndefined();
    expect(toWorkflowRunCreate(full, { exclusions: true }).spec.skills).toEqual(
      { exclude: [{ ref: "logging" }] }
    );
  });

  it("writes the run's target profile and archetype only with targetProfiles", () => {
    const picked = {
      ...start,
      targetProfile: { id: 11 },
      archetype: { id: 1 },
    };
    expect(toWorkflowRunCreate(picked).spec.targetProfile).toBeUndefined();
    expect(
      toWorkflowRunCreate(picked, { targetProfiles: true }).spec
    ).toMatchObject({ targetProfile: { id: 11 }, archetype: { id: 1 } });
    // "None" is sent as null, with no archetype; nothing sent stays absent.
    const none = toWorkflowRunCreate(
      { ...start, targetProfile: null, archetype: { id: 1 } },
      { targetProfiles: true }
    ).spec;
    expect(none.targetProfile).toBeNull();
    expect(none.archetype).toBeUndefined();
    const unsent = toWorkflowRunCreate(start, { targetProfiles: true }).spec;
    expect(unsent.targetProfile).toBeUndefined();
  });
});
