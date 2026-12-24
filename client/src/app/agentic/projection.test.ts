import {
  Agent,
  ApplicationMigrationDisplayStatus,
  ApplicationMigrationView,
  MigrationPlan,
  ModelProjection,
  getMigrationDisplayStatus,
  getPlanConfigurationChecks,
} from "@app/agentic";

const plan: MigrationPlan = {
  id: "1",
  name: "Java migration",
  description: "A reusable Plan.",
  stages: [
    {
      id: "1",
      name: "Migrate",
      agent: { id: "1", name: "Code Migrator" },
      instructions: "Apply the migration.",
      requiresApproval: false,
      order: 1,
    },
  ],
  migrationPaths: [
    {
      archetype: { id: 1, name: "Java EE" },
      targetProfile: { id: 2, name: "Quarkus" },
    },
  ],
};

const agent: Agent = {
  id: "1",
  name: "Code Migrator",
  description: "Migrates code.",
  model: { id: "1", name: "Approved Model" },
  skills: [],
  prompt: "Migrate the application.",
  capabilities: ["Code migration"],
  parameters: [],
};

const model: ModelProjection = {
  id: "1",
  name: "Approved Model",
  provider: { id: "1", name: "Provider" },
  model: "model-id",
  verificationStatus: "verified",
  isOrganizationDefault: true,
};

const view = (
  overrides: Partial<ApplicationMigrationView>
): ApplicationMigrationView => ({
  configured: true,
  intervention: "none",
  stages: [],
  ...overrides,
});

describe("getPlanConfigurationChecks", () => {
  it("fails the models check for a model that does not answer, not for one the Hub does not probe", () => {
    const modelsCheck = (
      verificationStatus: ModelProjection["verificationStatus"]
    ) =>
      getPlanConfigurationChecks(
        plan,
        [agent],
        [{ ...model, verificationStatus }]
      ).find((check) => check.id === "models")?.status;
    expect(modelsCheck("verified")).toBe("passed");
    expect(modelsCheck("notVerified")).toBe("passed");
    expect(modelsCheck("unreachable")).toBe("issue");
  });

  it("flags a Plan without stages", () => {
    const checks = getPlanConfigurationChecks({ ...plan, stages: [] }, [], []);
    expect(checks.find((c) => c.id === "stages")?.status).toBe("issue");
  });
});

describe("getPlanConfigurationChecks: what stops every run", () => {
  const agentRef = { id: "migrator", name: "Migrator" };

  it("is an issue that no model can be named, until one is verified", () => {
    const issues = (
      verificationStatus: ModelProjection["verificationStatus"]
    ) =>
      getPlanConfigurationChecks(
        // Read before the model was verified.
        { ...plan, runModels: [] },
        [{ ...agent, model: { id: "", name: "" } }],
        [{ ...model, verificationStatus }]
      )
        .filter(({ status }) => status === "issue")
        .map(({ id }) => id);
    expect(issues("pending")).toEqual(["agentModels"]);
    expect(issues("verified")).toEqual([]);
  });

  it.each<[string, Partial<MigrationPlan>, object]>([
    [
      "a required parameter without a default",
      {
        runBlocker: {
          kind: "missingParameter",
          agent: agentRef,
          parameter: "target_version",
        },
      },
      {
        id: "stageAgentRuns",
        status: "issue",
        detailValues: { agent: "Migrator", parameter: "target_version" },
      },
    ],
    [
      "a plan the Hub reports not ready",
      { readiness: { ready: false, message: "Agent is not Ready" } },
      { id: "ready", status: "issue" },
    ],
  ])("is an issue: %s", (_, overrides, issue) => {
    const checks = getPlanConfigurationChecks(
      { ...plan, ...overrides },
      [agent],
      [model]
    );
    expect(checks.filter(({ status }) => status === "issue")).toEqual([
      expect.objectContaining(issue),
    ]);
  });
});

describe("getMigrationDisplayStatus", () => {
  it.each<
    [Partial<ApplicationMigrationView>, ApplicationMigrationDisplayStatus]
  >([
    // Before a run: not configured, then blocked, then review, then ready.
    [{ configured: false, preflight: "ready" }, "notConfigured"],
    // A run's status always wins over the configuration.
    [{ configured: false, runPhase: "Running" }, "running"],
    [{ runPhase: "Running", intervention: "actionRequired" }, "actionRequired"],
    [{ runPhase: "Pending", preflight: "blocked" }, "pending"],
    [{ runPhase: "Failed", preflight: "ready" }, "failed"],
    [{ runPhase: "Canceled", preflight: "ready" }, "canceled"],
    [{ preflight: "blocked" }, "preflightBlocked"],
    [{ preflight: "reviewRequired" }, "reviewRequired"],
    [{ preflight: "ready" }, "preflightReady"],
    // No preflight yet: not ready, as the start dialog treats it.
    [{}, "preflightBlocked"],
  ])("%j -> %s", (overrides, expected) => {
    expect(getMigrationDisplayStatus(view(overrides))).toBe(expected);
  });
});
