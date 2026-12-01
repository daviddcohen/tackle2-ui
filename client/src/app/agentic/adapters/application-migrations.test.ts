import type { AgentResource } from "@app/api/agentic/contract";
import type {
  MigrationPathResource,
  ProposedWorkflow,
  ProposedWorkflowRun,
} from "@app/api/agentic/proposed";

import {
  MigrationComposition,
  PLAN_RUN_LABEL,
  toApplicationMigrationMap,
  toApplicationMigrations,
} from "./index";

const reasons: MigrationComposition["reasons"] = (block) => {
  switch (block.kind) {
    case "noModel":
      return `noModel:${block.agent}`;
    case "severalModels":
      return `severalModels:${block.agent}:${block.models.join(",")}`;
    case "missingParameter":
      return `missingParameter:${block.agent}:${block.parameter}`;
    case "notReady":
      return `notReady:${block.message}`;
    case "inProgress":
      return block.waiting != null ? `waiting:${block.waiting}` : block.kind;
    default:
      return block.kind;
  }
};

const workflow: ProposedWorkflow = {
  metadata: {
    name: "to-quarkus",
    annotations: { "konveyor.io/display-name": "To Quarkus" },
  },
  spec: {
    stages: [
      { name: "assess", agentRef: "analyzer" },
      { name: "migrate", agentRef: "migrator" },
    ],
  },
};

const agent = (name: string, gateways: string[]): AgentResource => ({
  metadata: { name },
  spec: {
    image: "agent:latest",
    prompt: "",
    gateways: gateways.map((ref) => ({ ref })),
  },
});

const path: MigrationPathResource = {
  archetype: { id: 2, name: "Java EE" },
  targetProfile: { id: 3, name: "Quarkus" },
  workflow: "to-quarkus",
  applications: [
    { id: 1, name: "Inventory" },
    { id: 2, name: "Billing" },
  ],
};

const run = (
  name: string,
  applicationId: number,
  phase: NonNullable<ProposedWorkflowRun["status"]>["phase"],
  startTime: string,
  awaiting = false
): ProposedWorkflowRun => ({
  metadata: {
    name,
    labels: {
      "konveyor.io/application": String(applicationId),
      [PLAN_RUN_LABEL]: name.replace(/-\d+$/, ""),
    },
  },
  spec: { workflowRef: "to-quarkus" },
  status: {
    phase,
    startTime,
    stages: [
      { name: "assess", phase: "Succeeded", completionTime: startTime },
      {
        name: "migrate",
        displayName: "Migrate",
        phase: phase === "Succeeded" ? "Succeeded" : "Running",
        ...(awaiting ? { awaitingDecision: { since: startTime } } : {}),
      },
    ],
  },
});

const composition = (
  extra: Partial<MigrationComposition> = {}
): MigrationComposition => ({
  applicationIds: [1, 2],
  runs: [],
  migrationPaths: [path],
  applications: new Map([
    [1, { name: "Inventory", repository: { url: "https://git/inventory" } }],
    [2, { name: "Billing", repository: { url: "https://git/billing" } }],
  ]),
  workflows: new Map([["to-quarkus", workflow]]),
  agents: new Map([
    ["analyzer", agent("analyzer", ["claude"])],
    ["migrator", agent("migrator", ["claude"])],
  ]),
  stageApproval: true,
  reasons,
  ...extra,
});

describe("composed application migrations", () => {
  it("is ready on a single runnable path, with the plan and profile", () => {
    expect(toApplicationMigrations(composition())[1]).toEqual({
      configured: true,
      targetProfile: { id: 3, name: "Quarkus" },
      archetype: { id: 2, name: "Java EE" },
      plan: { id: "to-quarkus", name: "To Quarkus" },
      migrationPaths: [
        {
          archetype: { id: 2, name: "Java EE" },
          targetProfile: { id: 3, name: "Quarkus" },
          plan: { id: "to-quarkus", name: "To Quarkus" },
        },
      ],
      preflight: "ready",
      intervention: "none",
      stages: [],
    });
  });

  it("follows the application's latest run, by its batch label", () => {
    const view = toApplicationMigrations(
      composition({
        runs: [
          run("old-1", 1, "Succeeded", "2026-11-01T09:00:00Z"),
          run("new-1", 1, "Running", "2026-11-02T09:00:00Z", true),
          run("new-2", 2, "Running", "2026-11-02T09:00:00Z"),
        ],
      })
    )[1];
    expect(view).toMatchObject({
      planRun: { id: "new", name: "new" },
      planRunPlan: { id: "to-quarkus", name: "To Quarkus" },
      runPhase: "AwaitingApproval",
      currentStage: "Migrate",
      intervention: "actionRequired",
      startedAt: "2026-11-02T09:00:00Z",
      stages: [
        {
          stageName: "assess",
          phase: "Succeeded",
          completedAt: "2026-11-02T09:00:00Z",
        },
        { stageName: "Migrate", phase: "AwaitingApproval" },
      ],
    });
  });

  it.each([
    [
      "no plan",
      composition({ migrationPaths: [{ ...path, workflow: undefined }] }),
      "notConfigured",
    ],
    [
      "a run in progress",
      composition({
        runs: [run("r-1", 1, "Running", "2026-11-02T09:00:00Z")],
      }),
      "inProgress",
    ],
    [
      "no repository",
      composition({ applications: new Map([[1, { name: "Inventory" }]]) }),
      "noRepository",
    ],
    [
      "a Subversion repository",
      composition({
        applications: new Map([
          [
            1,
            {
              name: "Inventory",
              repository: { kind: "subversion", url: "https://svn/inv" },
            },
          ],
        ]),
      }),
      "unsupportedRepository",
    ],
    [
      "no source credential",
      composition({
        identities: [{ kind: "source", default: false }],
      }),
      "noCredential",
    ],
    [
      "a stage agent without a model",
      composition({
        agents: new Map([
          ["analyzer", agent("analyzer", ["claude"])],
          ["migrator", agent("migrator", [])],
        ]),
      }),
      "noModel:migrator",
    ],
    [
      "a stage agent with several models",
      composition({
        agents: new Map([
          ["analyzer", agent("analyzer", ["claude", "gpt"])],
          ["migrator", agent("migrator", ["claude"])],
        ]),
      }),
      "severalModels:analyzer:claude,gpt",
    ],
    [
      "a stage agent with a required parameter and no default",
      composition({
        agents: new Map([
          ["analyzer", agent("analyzer", ["claude"])],
          [
            "migrator",
            {
              ...agent("migrator", ["claude"]),
              spec: {
                image: "agent:latest",
                gateways: [{ ref: "claude" }],
                params: [{ name: "target_version", required: true }],
              },
            },
          ],
        ]),
      }),
      "missingParameter:migrator:target_version",
    ],
    [
      "a plan the Hub reports not ready",
      composition({
        workflows: new Map([
          [
            "to-quarkus",
            {
              ...workflow,
              status: {
                conditions: [
                  {
                    type: "Ready",
                    status: "False",
                    reason: "AgentsNotReady",
                    message: 'stage "migrate": Agent "migrator" is not Ready',
                  },
                ],
              },
            },
          ],
        ]),
      }),
      'notReady:stage "migrate": Agent "migrator" is not Ready',
    ],
  ])("is blocked with a reason on %s", (_case, input, reason) => {
    expect(toApplicationMigrations(input)[1]).toMatchObject({
      preflight: "blocked",
      preflightReason: reason,
    });
  });

  it("finds the source credential the way the harness does", () => {
    const views = toApplicationMigrations(
      composition({
        applications: new Map([
          [
            1,
            {
              name: "Inventory",
              repository: { url: "https://git/inventory" },
              identities: [{ role: "source" }],
            },
          ],
          [2, { name: "Billing", repository: { url: "https://git/billing" } }],
        ]),
        identities: [],
      })
    );
    expect(views[1]).toMatchObject({ preflight: "ready" });
    expect(views[2]).toMatchObject({
      preflight: "blocked",
      preflightReason: "noCredential",
    });
    // A default source credential serves every application.
    expect(
      toApplicationMigrations(
        composition({ identities: [{ kind: "source", default: true }] })
      )[2]
    ).toMatchObject({ preflight: "ready" });
  });

  it("says why the latest run waits, when it has not started", () => {
    const message = 'AgentWorkflow "to-quarkus" is not Ready';
    const waiting: ProposedWorkflowRun = {
      metadata: {
        name: "w-1",
        labels: { "konveyor.io/application": "1", [PLAN_RUN_LABEL]: "w" },
      },
      spec: { workflowRef: "to-quarkus" },
      status: {
        conditions: [
          {
            type: "Ready",
            status: "False",
            reason: "WorkflowNotReady",
            message,
          },
        ],
      },
    };
    expect(
      toApplicationMigrations(composition({ runs: [waiting] }))[1]
    ).toMatchObject({
      preflight: "blocked",
      preflightReason: `waiting:${message}`,
    });
  });

  it("always carries a preflight, without the paths too (targetProfilePlans off)", () => {
    const off = toApplicationMigrations(
      composition({ migrationPaths: undefined })
    );
    expect(off[1]).toMatchObject({ configured: true, preflight: "ready" });
    expect(off[1]).not.toHaveProperty("preflightReason");
    expect(off[1]).not.toHaveProperty("migrationPaths");
    const blocked = toApplicationMigrations(
      composition({
        migrationPaths: undefined,
        runs: [run("r-2", 2, "Pending", "2026-11-02T09:00:00Z")],
      })
    );
    expect(blocked[2]).toMatchObject({
      preflight: "blocked",
      preflightReason: "inProgress",
    });
  });

  it("names the stage that is starting, its AgentRun created", () => {
    const starting = (
      phase: NonNullable<ProposedWorkflowRun["status"]>["phase"]
    ): ProposedWorkflowRun => ({
      ...run("r-1", 1, phase, "2026-11-02T09:00:00Z"),
      status: {
        phase,
        startTime: "2026-11-02T09:00:00Z",
        stages: [
          { name: "assess", phase: "Pending", agentRunName: "r-1-assess" },
          { name: "migrate", displayName: "Migrate", phase: "Pending" },
        ],
      },
    });
    expect(
      toApplicationMigrations(composition({ runs: [starting("Running")] }))[1]
    ).toMatchObject({ runPhase: "Running", currentStage: "assess" });
    // An ended run is at no stage.
    expect(
      toApplicationMigrations(composition({ runs: [starting("Failed")] }))[1]
        .currentStage
    ).toBeUndefined();
  });

  it("says why its own latest run waits, is held or failed", () => {
    const withStatus = (
      applicationId: number,
      status: NonNullable<ProposedWorkflowRun["status"]>
    ): ProposedWorkflowRun => ({
      ...run(`r-${applicationId}`, applicationId, status.phase, ""),
      status,
    });
    const ready = (reason: string, message: string) => [
      { type: "Ready", status: "False" as const, reason, message },
    ];
    const views = toApplicationMigrations(
      composition({
        runs: [
          withStatus(1, {
            phase: "Running",
            startTime: "2026-11-02T09:00:00Z",
            conditions: ready(
              "WorkflowNotReady",
              'AgentWorkflow "to-quarkus" is not Ready'
            ),
          }),
          withStatus(2, {
            phase: "Pending",
            conditions: ready(
              "WorkflowNotReady",
              'AgentWorkflow "to-quarkus" is not Ready'
            ),
          }),
        ],
      })
    );
    expect(views[1]).toMatchObject({
      heldReason: 'AgentWorkflow "to-quarkus" is not Ready',
    });
    expect(views[1]).not.toHaveProperty("waitingReason");
    expect(views[2]).toMatchObject({
      waitingReason: 'AgentWorkflow "to-quarkus" is not Ready',
    });
    expect(views[2]).not.toHaveProperty("heldReason");

    const failed = toApplicationMigrations(
      composition({
        runs: [
          withStatus(1, {
            phase: "Failed",
            startTime: "2026-11-02T09:00:00Z",
            completionTime: "2026-11-02T09:05:00Z",
            conditions: ready(
              "WorkflowNotFound",
              'AgentWorkflow "to-quarkus" not found'
            ),
          }),
        ],
      })
    )[1];
    expect(failed).toMatchObject({
      failureReason: 'AgentWorkflow "to-quarkus" not found',
    });
  });

  it("does not await a decision while the stage decision is not read", () => {
    const view = toApplicationMigrations(
      composition({
        stageApproval: false,
        runs: [run("r-1", 1, "Running", "2026-11-02T09:00:00Z", true)],
      })
    )[1];
    expect(view).toMatchObject({ runPhase: "Running", intervention: "none" });
  });

  it("takes the Hub's aggregates as they are, keyed by application", () => {
    expect(
      toApplicationMigrationMap([
        {
          application: { id: 7, name: "Portal" },
          configured: true,
          preflight: "ready",
          intervention: "none",
          stages: [],
        },
      ])
    ).toEqual({
      7: {
        configured: true,
        preflight: "ready",
        intervention: "none",
        stages: [],
      },
    });
  });
});
