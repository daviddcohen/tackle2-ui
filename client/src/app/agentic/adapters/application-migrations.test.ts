import type { AgentResource } from "@app/api/agentic/contract";
import type {
  ApplicationMigrationResource,
  MigrationPathResource,
  ProposedWorkflow,
  ProposedWorkflowRun,
} from "@app/api/agentic/proposed";

import {
  MigrationComposition,
  toApplicationMigrationMap,
  toApplicationMigrations,
} from "./index";

const workflow: ProposedWorkflow = {
  metadata: {
    name: "to-quarkus",
    annotations: { "konveyor.io/display-name": "To Quarkus" },
  },
  spec: { stages: [{ name: "migrate", agentRef: "migrator" }] },
};

const agent = (...models: string[]): AgentResource => ({
  metadata: { name: "migrator" },
  spec: {
    image: "agent:latest",
    prompt: "",
    gateways: models.map((ref) => ({ ref })),
  },
});

const path: MigrationPathResource = {
  archetype: { id: 2, name: "Java EE" },
  targetProfile: { id: 3, name: "Quarkus" },
  workflow: "to-quarkus",
  applications: [{ id: 1, name: "Inventory" }],
};

const repository = { url: "https://git.example.com/inventory" };

const run = (
  name: string,
  createdAt: string,
  status: ProposedWorkflowRun["status"] = { phase: "Running" }
): ProposedWorkflowRun => ({
  metadata: {
    name,
    creationTimestamp: createdAt,
    labels: { "konveyor.io/application": "1" },
  },
  spec: { workflowRef: "to-quarkus" },
  status,
});

/** The view of application 1, composed on a Hub that serves none. */
const compose = (parts: Partial<MigrationComposition> = {}) =>
  toApplicationMigrations({
    applicationIds: [1],
    runs: [],
    migrationPaths: [path],
    applications: new Map([[1, { repository }]]),
    identities: [{ kind: "source", default: true }],
    workflows: new Map([["to-quarkus", workflow]]),
    agents: new Map([["migrator", agent("claude")]]),
    stageApproval: true,
    reasons: ({ kind }) => kind,
    ...parts,
  })[1];

describe("toApplicationMigrations", () => {
  it("is ready, with the target profile and plan", () => {
    expect(compose()).toMatchObject({
      configured: true,
      preflight: "ready",
      migrationPaths: [
        {
          archetype: { id: 2, name: "Java EE" },
          targetProfile: { id: 3, name: "Quarkus" },
          plan: { id: "to-quarkus", name: "To Quarkus" },
        },
      ],
    });
  });

  it("is not configured, but ready, when no target profile has a plan", () => {
    expect(
      compose({ migrationPaths: [{ ...path, workflow: undefined }] })
    ).toMatchObject({ configured: false, preflight: "ready" });
  });

  it.each<[string, Partial<MigrationComposition>]>([
    ["inProgress", { runs: [run("r-1", "2026-11-02T09:00:00Z")] }],
    ["noRepository", { applications: new Map([[1, {}]]) }],
    ["noCredential", { identities: [] }],
    ["noModel", { agents: new Map([["migrator", agent()]]) }],
    [
      "severalModels",
      { agents: new Map([["migrator", agent("claude", "gpt")]]) },
    ],
  ])("is blocked: %s", (reason, parts) => {
    expect(compose(parts)).toMatchObject({
      preflight: "blocked",
      preflightReason: reason,
    });
  });

  it("follows the latest run", () => {
    const view = compose({
      runs: [
        run("older", "2026-10-31T09:00:00Z", { phase: "Failed" }),
        run("new", "2026-11-02T09:00:00Z", {
          phase: "Running",
          stages: [
            {
              name: "migrate",
              displayName: "Migrate",
              phase: "Running",
              awaitingDecision: { since: "2026-11-02T09:10:00Z" },
            },
          ],
        }),
        run("old", "2026-11-01T09:00:00Z", { phase: "Succeeded" }),
      ],
    });
    expect(view).toMatchObject({
      planRun: { name: "new" },
      planRunPlan: { name: "To Quarkus" },
      runPhase: "AwaitingApproval",
      currentStage: "Migrate",
      intervention: "actionRequired",
    });
  });

  it("ends with its run, though the Hub left the stage running", () => {
    const view = compose({
      runs: [
        run("r-1", "2026-11-02T09:00:00Z", {
          phase: "Failed",
          stages: [
            { name: "migrate", displayName: "Migrate", phase: "Running" },
          ],
        }),
      ],
    });
    expect(view).toMatchObject({
      runPhase: "Failed",
      intervention: "none",
      stages: [{ stageName: "Migrate", phase: "Failed" }],
    });
  });

  it.each([
    ["waitingReason", { phase: "Pending" }],
    ["heldReason", { phase: "Running", startTime: "2026-11-02T09:00:00Z" }],
    ["failureReason", { phase: "Failed", startTime: "2026-11-02T09:00:00Z" }],
  ] as const)("gives the run's %s", (field, status) => {
    const message = 'AgentWorkflow "to-quarkus" is not Ready';
    const view = compose({
      runs: [
        run("r-1", "2026-11-02T09:00:00Z", {
          ...status,
          conditions: [
            {
              type: "Ready",
              status: "False",
              reason: "WorkflowNotReady",
              message,
            },
          ],
        }),
      ],
    });
    expect(view[field]).toBe(message);
  });
});

describe("toApplicationMigrationMap", () => {
  const aggregate = (
    overrides: Partial<ApplicationMigrationResource> = {}
  ): ApplicationMigrationResource => ({
    application: { id: 7, name: "Portal" },
    configured: true,
    intervention: "none",
    stages: [],
    ...overrides,
  });

  it("reads Go's null lists as empty, and Cancelled as Canceled", () => {
    const none = null as unknown as [];
    expect(toApplicationMigrationMap(null)).toEqual({});
    expect(
      toApplicationMigrationMap([
        aggregate({ runPhase: "Cancelled", stages: none }),
      ])
    ).toEqual({
      7: {
        configured: true,
        intervention: "none",
        runPhase: "Canceled",
        stages: [],
      },
    });
  });

  it("blocks on a preflight it does not know", () => {
    expect(
      toApplicationMigrationMap([
        aggregate({ preflight: "quarantined" as never }),
      ])[7].preflight
    ).toBe("blocked");
  });
});
