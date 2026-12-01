import {
  Agent,
  ApplicationMigrationDisplayStatus,
  ApplicationMigrationView,
  MigrationPlan,
  ModelProjection,
  PlanRun,
  durationFallbackKey,
  getApplicationPlans,
  getMigrationDisplayStatus,
  getOrderedStageRuns,
  getPlanConfigurationChecks,
  getStageDefinition,
  getStagesWithUnverifiedModel,
  getStagesWithoutModel,
  isActivePlanRun,
  isAwaitingDecision,
  isPreflightReady,
  isTerminalRunPhase,
  planStagesInOrder,
  preflightStatus,
  startedSortValue,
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
  it("derives Model configuration checks from Agent relationships", () => {
    const connectedChecks = getPlanConfigurationChecks(plan, [agent], [model]);
    expect(connectedChecks.find((check) => check.id === "models")?.status).toBe(
      "passed"
    );

    const disconnectedChecks = getPlanConfigurationChecks(
      plan,
      [agent],
      [{ ...model, verificationStatus: "unreachable" }]
    );
    expect(
      disconnectedChecks.find((check) => check.id === "models")?.status
    ).toBe("issue");

    // A provider the Hub does not probe (Ready, VerificationSkipped) is usable.
    const unprobedChecks = getPlanConfigurationChecks(
      plan,
      [agent],
      [{ ...model, verificationStatus: "notVerified" }]
    );
    expect(unprobedChecks.find((check) => check.id === "models")?.status).toBe(
      "passed"
    );
  });

  it("does not evaluate Models while Agents or Models are not loaded", () => {
    const checks = getPlanConfigurationChecks(plan, undefined, [model]);
    expect(checks.find((c) => c.id === "models")?.status).toBe("notEvaluated");
  });

  it("flags a Plan without stages", () => {
    const checks = getPlanConfigurationChecks({ ...plan, stages: [] }, [], []);
    expect(checks.find((c) => c.id === "stages")?.status).toBe("issue");
  });

  it("checks stages, agent models and models: no target profile or skills check", () => {
    // A plan no target profile uses is run when someone picks it, so it is
    // not a configuration problem; "Skills found" could never warn.
    const checks = getPlanConfigurationChecks(
      { ...plan, migrationPaths: [] },
      [agent],
      [model]
    );
    // In the order the plan page alert lists the issues.
    expect(checks.map((check) => check.id)).toEqual([
      "stages",
      "agentModels",
      "models",
    ]);
    expect(checks.every((check) => check.status === "passed")).toBe(true);
  });
});

describe("getPlanConfigurationChecks: a stage agent that fails every run", () => {
  const agentRef = { id: "migrator", name: "Migrator" };

  it("is an issue, after the agent models, for several models", () => {
    const checks = getPlanConfigurationChecks(
      {
        ...plan,
        runBlocker: {
          kind: "severalModels",
          agent: agentRef,
          models: ["claude", "gpt"],
        },
      },
      [agent],
      [model]
    );
    expect(checks.map((check) => check.id)).toEqual([
      "stages",
      "agentModels",
      "stageAgentRuns",
      "models",
    ]);
    expect(checks.find((check) => check.id === "stageAgentRuns")).toEqual({
      id: "stageAgentRuns",
      labelKey: "agentic.plan.configurationCheck.stageAgentRuns.label",
      status: "issue",
      detailKey: "agentic.plan.configurationCheck.stageAgentRuns.severalModels",
      detailValues: { agent: "Migrator", models: "claude, gpt" },
    });
  });

  it("is an issue for a required parameter without a default", () => {
    const checks = getPlanConfigurationChecks(
      {
        ...plan,
        runBlocker: {
          kind: "missingParameter",
          agent: agentRef,
          parameter: "target_version",
        },
      },
      [agent],
      [model]
    );
    expect(checks.find((check) => check.id === "stageAgentRuns")).toMatchObject(
      {
        status: "issue",
        detailValues: { agent: "Migrator", parameter: "target_version" },
      }
    );
  });

  it("is not listed otherwise: the agent models check covers no model", () => {
    const checks = getPlanConfigurationChecks(
      { ...plan, runBlocker: { kind: "noModel", agent: agentRef } },
      [agent],
      [model]
    );
    expect(checks.map((check) => check.id)).not.toContain("stageAgentRuns");
  });
});

describe("getPlanConfigurationChecks: the plan's Ready condition", () => {
  it("is an issue when the Hub reports the plan not ready, last", () => {
    const checks = getPlanConfigurationChecks(
      {
        ...plan,
        readiness: {
          ready: false,
          message: 'stage "first": Agent "a" is not Ready',
        },
      },
      [agent],
      [model]
    );
    expect(checks.map((check) => check.id)).toEqual([
      "stages",
      "agentModels",
      "models",
      "ready",
    ]);
    expect(checks.find((check) => check.id === "ready")).toMatchObject({
      status: "issue",
      detailKey: "agentic.plan.configurationCheck.ready.notReady",
    });
  });

  it("passes for a ready plan, and is left out until the Hub reports it", () => {
    expect(
      getPlanConfigurationChecks(
        { ...plan, readiness: { ready: true } },
        [agent],
        [model]
      ).find((check) => check.id === "ready")?.status
    ).toBe("passed");
    expect(
      getPlanConfigurationChecks(plan, [agent], [model]).some(
        (check) => check.id === "ready"
      )
    ).toBe(false);
  });
});

describe("getStagesWithUnverifiedModel", () => {
  const stage = (id: string, order: number, agentId: string) => ({
    ...plan.stages[0],
    id,
    name: `Stage ${id}`,
    order,
    agent: { id: agentId, name: `Agent ${agentId}` },
  });
  const pending: ModelProjection = {
    ...model,
    id: "2",
    name: "Pending Model",
    verificationStatus: "pending",
  };
  const pendingAgent: Agent = {
    ...agent,
    id: "2",
    model: { id: "2", name: "Pending Model" },
  };

  it("lists the stages, in order, whose agent's model is not verified", () => {
    const affected = getStagesWithUnverifiedModel(
      {
        ...plan,
        stages: [stage("b", 3, "2"), stage("a", 1, "1"), stage("c", 2, "2")],
      },
      [agent, pendingAgent],
      [model, pending]
    );
    expect(affected.map((item) => item.stage.id)).toEqual(["c", "b"]);
    expect(affected[0].agent).toBe(pendingAgent);
    expect(affected[0].model).toBe(pending);
  });

  it("counts a stage whose agent or model is missing", () => {
    const affected = getStagesWithUnverifiedModel(
      { ...plan, stages: [stage("a", 1, "9"), stage("b", 2, "2")] },
      [agent, pendingAgent],
      [model]
    );
    expect(affected).toEqual([
      expect.objectContaining({ agent: undefined, model: undefined }),
      expect.objectContaining({ agent: pendingAgent, model: undefined }),
    ]);
  });

  it("leaves out a stage whose agent has no model: that one has no model, not an unverified one", () => {
    const modelless: Agent = { ...agent, id: "3", model: { id: "", name: "" } };
    const plan3 = { ...plan, stages: [stage("a", 1, "3"), stage("b", 2, "2")] };
    expect(
      getStagesWithUnverifiedModel(plan3, [modelless, pendingAgent], [pending])
    ).toEqual([expect.objectContaining({ agent: pendingAgent })]);
    expect(getStagesWithoutModel(plan3, [modelless, pendingAgent])).toEqual([
      { stage: plan3.stages[0], agent: modelless },
    ]);
  });

  it("counts the stages whose agent has no model in their own check", () => {
    const modelless: Agent = { ...agent, id: "3", model: { id: "", name: "" } };
    const plan3 = { ...plan, stages: [stage("a", 1, "3"), stage("b", 2, "3")] };
    const checks = getPlanConfigurationChecks(plan3, [modelless], [model]);
    expect(checks.find((check) => check.id === "agentModels")).toMatchObject({
      status: "issue",
      detailKey: "agentic.plan.configurationCheck.agentModels.missing",
      detailValues: { count: 2 },
    });
    expect(checks.find((check) => check.id === "models")?.status).toBe(
      "passed"
    );
    expect(
      getPlanConfigurationChecks(plan3, undefined, [model]).find(
        (check) => check.id === "agentModels"
      )?.status
    ).toBe("notEvaluated");
  });

  it("gives the Models check its count", () => {
    const checks = getPlanConfigurationChecks(
      { ...plan, stages: [stage("a", 1, "2"), stage("b", 2, "2")] },
      [pendingAgent],
      [pending]
    );
    expect(checks.find((check) => check.id === "models")).toMatchObject({
      status: "issue",
      detailValues: { count: 2 },
    });
  });
});

describe("getMigrationDisplayStatus", () => {
  it.each<
    [Partial<ApplicationMigrationView>, ApplicationMigrationDisplayStatus]
  >([
    [{ configured: false }, "notConfigured"],
    [{ runPhase: "Running", intervention: "actionRequired" }, "actionRequired"],
    [{ runPhase: "Pending", preflight: "blocked" }, "pending"],
    [{ runPhase: "Running" }, "running"],
    [{ runPhase: "Failed", preflight: "ready" }, "failed"],
    [{ runPhase: "Succeeded", preflight: "blocked" }, "succeeded"],
    [{ preflight: "blocked" }, "preflightBlocked"],
    [{ preflight: "reviewRequired" }, "reviewRequired"],
    [{ preflight: "ready" }, "preflightReady"],
    // No preflight yet: not ready, as the start dialog treats it.
    [{}, "preflightBlocked"],
  ])("%j -> %s", (overrides, expected) => {
    expect(getMigrationDisplayStatus(view(overrides))).toBe(expected);
  });

  it("lets only a ready preflight start, never an absent one", () => {
    expect(isPreflightReady({ preflight: "ready" })).toBe(true);
    expect(isPreflightReady({ preflight: "reviewRequired" })).toBe(false);
    expect(isPreflightReady({})).toBe(false);
    expect(preflightStatus({})).toBe("blocked");
  });
});

describe("run helpers", () => {
  const run: PlanRun = {
    id: "9",
    name: "Run #9",
    planId: "1",
    planName: "Java migration",
    applications: [{ id: 1, name: "App" }],
    status: "Running",
    targetBranch: "main",
    startedAt: "2026-09-01T00:00:00Z",
    stageRuns: [
      {
        stageId: "b",
        name: "Second",
        agent: { id: "1", name: "Code Migrator" },
        instructions: "",
        requiresApproval: false,
        order: 2,
        status: "Pending",
      },
      {
        stageId: "a",
        name: "First",
        agent: { id: "1", name: "Code Migrator" },
        instructions: "Do it",
        requiresApproval: true,
        order: 1,
        status: "Running",
      },
    ],
  };

  it("classifies terminal phases", () => {
    expect(isTerminalRunPhase("Succeeded")).toBe(true);
    expect(isTerminalRunPhase("Failed")).toBe(true);
    expect(isTerminalRunPhase("AwaitingApproval")).toBe(false);
    expect(isTerminalRunPhase(undefined)).toBe(false);
    expect(isActivePlanRun(run)).toBe(true);
    expect(isActivePlanRun({ ...run, status: "Succeeded" })).toBe(false);
    expect(isActivePlanRun(undefined)).toBe(false);
  });

  it("names why a duration cannot be read from the phase", () => {
    expect(durationFallbackKey("Pending")).toBe("terms.notStarted");
    expect(durationFallbackKey("Running")).toBe(
      "agentic.stageRunsTable.notFinished"
    );
    expect(durationFallbackKey("AwaitingApproval")).toBe(
      "agentic.stageRunsTable.notFinished"
    );
    expect(durationFallbackKey("Succeeded")).toBe("agentic.common.unavailable");
    expect(durationFallbackKey("Failed")).toBe("agentic.common.unavailable");
  });

  it("sorts a pending run as the newest and a run without a start as the oldest", () => {
    const started = "2026-11-10T10:06:00Z";
    expect(startedSortValue("Running", started)).toBe(Date.parse(started));
    // A pending run has not started, whatever its startedAt says.
    expect(startedSortValue("Pending", started)).toBe(Number.MAX_SAFE_INTEGER);
    expect(startedSortValue("Pending")).toBe(Number.MAX_SAFE_INTEGER);
    expect(startedSortValue("Failed")).toBe(0);
    expect(startedSortValue("Succeeded", started)).toBeGreaterThan(
      startedSortValue("Failed")
    );
  });

  it("orders plan stages by their order, leaving the plan as it was", () => {
    const stages = [
      { id: "b", order: 2 },
      { id: "a", order: 1 },
    ];
    expect(
      planStagesInOrder({ stages } as unknown as MigrationPlan).map(
        (stage) => stage.id
      )
    ).toEqual(["a", "b"]);
    expect(stages.map((stage) => stage.id)).toEqual(["b", "a"]);
  });

  it("orders stage runs and exposes the run's stage snapshot", () => {
    expect(getOrderedStageRuns(run).map((s) => s.stageId)).toEqual(["a", "b"]);
    expect(getStageDefinition(run.stageRuns[1])).toEqual({
      id: "a",
      name: "First",
      agent: { id: "1", name: "Code Migrator" },
      instructions: "Do it",
      requiresApproval: true,
      order: 1,
    });
  });
});

describe("getApplicationPlans", () => {
  const javaEE = { id: 1, name: "Java EE Application" };
  const quarkusPlan = { id: "1", name: "Java EE to Quarkus" };
  const liftPlan = { id: "3", name: "Java lift and shift" };
  const base: ApplicationMigrationView = {
    configured: true,
    intervention: "none",
    stages: [],
  };

  it("lists the plan of each migration path once, in path order", () => {
    expect(
      getApplicationPlans({
        ...base,
        migrationPaths: [
          {
            archetype: javaEE,
            targetProfile: { id: 12, name: "OpenJDK 21 on OpenShift" },
            plan: liftPlan,
          },
          { archetype: javaEE, targetProfile: { id: 13, name: "Payara 6" } },
          {
            archetype: javaEE,
            targetProfile: { id: 11, name: "Quarkus 3.x" },
            plan: quarkusPlan,
          },
          {
            archetype: { id: 3, name: "Legacy Java Application" },
            targetProfile: { id: 32, name: "Java 8 on OpenShift" },
            plan: liftPlan,
          },
        ],
      })
    ).toEqual([liftPlan, quarkusPlan]);
  });

  it("falls back to the default plan when the paths are not reported", () => {
    expect(getApplicationPlans({ ...base, plan: quarkusPlan })).toEqual([
      quarkusPlan,
    ]);
    expect(getApplicationPlans(base)).toEqual([]);
    // Reported paths win, even without a plan on any of them.
    expect(
      getApplicationPlans({ ...base, plan: quarkusPlan, migrationPaths: [] })
    ).toEqual([]);
  });
});

describe("isAwaitingDecision", () => {
  it("is true only while a decision is pending", () => {
    expect(isAwaitingDecision("AwaitingApproval")).toBe(true);
    (["Pending", "Running", "Succeeded", "Failed", undefined] as const).forEach(
      (status) => expect(isAwaitingDecision(status)).toBe(false)
    );
  });
});
