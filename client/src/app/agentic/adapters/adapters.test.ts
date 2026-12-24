/**
 * What the adapters do beyond the plain mapping, which the REST tests
 * (`api/rest/agentic`) and `real-samples.test.ts` hold.
 */
import type {
  AgentResource,
  AgentWorkflow,
  Gateway,
  SkillCard,
} from "@app/api/agentic/contract";

import type { AgentRequest, ModelProjection } from "../types";

import {
  toAgentSpec,
  toAgentTestRun,
  toGatewaySpec,
  toMigrationPlan,
  toPlanRunBlocker,
  toSkill,
  toSkillCardSpec,
  toVerificationStatus,
  toWorkflowSpec,
} from "./index";

const gateway: Gateway = {
  metadata: { name: "claude" },
  spec: {
    provider: "anthropic",
    endpoint: "https://api.anthropic.com",
    credentialRef: { secretName: "anthropic", key: "api-key" },
    model: { name: "claude-sonnet-4-6", contextWindow: 200000 },
  },
};

const agentRequest: AgentRequest = {
  name: "migrate",
  description: "",
  model: { id: "claude" },
  skills: [],
  skillCollections: [],
  prompt: "",
  capabilities: [],
  parameters: [],
};

const workflow: AgentWorkflow = {
  metadata: { name: "to-quarkus" },
  spec: {
    guide: "One application per run.",
    stages: [
      { name: "assess", agentRef: "analyzer" },
      {
        name: "migrate",
        agentRef: "migrator",
        execution: { mode: "approve", maxTurns: 40 },
      },
    ],
  },
};

// The Hub replaces the whole spec on PUT: what a writer leaves out is lost.
describe("a save keeps fields this UI does not know", () => {
  const future = { futureField: { enabled: true } };

  it("of a model", () => {
    expect(
      toGatewaySpec(
        { name: "claude", model: "claude-next" },
        { ...gateway.spec, ...future }
      )
    ).toMatchObject(future);
  });

  it("of an agent's skills, collections and parameters", () => {
    const spec = toAgentSpec(
      {
        ...agentRequest,
        skills: [{ id: "added" }, { id: "kept" }],
        skillCollections: [{ id: "java" }],
        parameters: [{ name: "target", type: "string", description: "" }],
      },
      {
        image: "i",
        skillCards: [{ ref: "removed" }, { ref: "kept", ...future }],
        skillCollections: [{ ref: "java", ...future }],
        params: [{ name: "target", ...future }],
      }
    );
    expect(spec.skillCards).toEqual([
      { ref: "added" },
      { ref: "kept", ...future },
    ]);
    expect(spec.skillCollections).toEqual([{ ref: "java", ...future }]);
    expect(spec.params?.[0]).toMatchObject(future);
  });

  it("of a skill, when its source changes too", () => {
    const git: SkillCard = {
      metadata: { name: "jakarta" },
      spec: {
        source: "https://github.com/konveyor/rulesets",
        ref: "main",
        subPath: "jakarta",
        tags: ["java"],
        ...future,
      },
    };
    expect(toSkill(git)).toMatchObject({
      sourceType: "git",
      repoUrl: "https://github.com/konveyor/rulesets",
      repoBranch: "main",
      repoPath: "jakarta",
    });
    expect(
      toSkillCardSpec(
        {
          name: "Jakarta EE",
          description: "",
          sourceType: "oci",
          imageRef: "quay.io/konveyor/skills:2",
          repoPath: "/jakarta-ee/",
        },
        git.spec
      )
    ).toEqual({
      displayName: "Jakarta EE",
      image: "quay.io/konveyor/skills:2",
      subPath: "jakarta-ee",
      tags: ["java"],
      ...future,
    });
  });
});

describe("the stages of a saved plan", () => {
  const stage = { instructions: "", requiresApproval: false };
  const plan = { name: "to-quarkus", description: "" };
  const migrate = {
    ...stage,
    id: "migrate",
    name: "migrate",
    agent: { id: "migrator" },
  };
  const assess = {
    ...stage,
    id: "assess",
    name: "assess",
    agent: { id: "analyzer" },
  };

  it("keep their settings when they change order", () => {
    expect(
      toWorkflowSpec({ ...plan, stages: [migrate, assess] }, workflow.spec)
    ).toEqual({
      guide: "One application per run.",
      stages: [
        { name: "migrate", agentRef: "migrator", execution: { maxTurns: 40 } },
        { name: "assess", agentRef: "analyzer" },
      ],
    });
  });

  it("get different names when two new ones have one display name", () => {
    const added = { ...stage, name: "Migrate", agent: { id: "verifier" } };
    const { stages } = toWorkflowSpec(
      { ...plan, stages: [migrate, added, added] },
      workflow.spec
    );
    expect(stages.map(({ name }) => name)).toEqual([
      "migrate",
      "migrate-2",
      "migrate-3",
    ]);
  });
});

describe("a model's status", () => {
  const statusOf = (
    status: "True" | "False",
    reason: string,
    observedGeneration = 2
  ) =>
    toVerificationStatus({
      ...gateway,
      metadata: { name: "claude", generation: 2 },
      status: {
        conditions: [{ type: "Ready", status, reason, observedGeneration }],
      },
    });

  it("follows the Ready condition of the Gateway as it is now", () => {
    expect(statusOf("True", "ConnectionVerified")).toBe("verified");
    expect(statusOf("False", "AuthenticationFailed")).toBe("unreachable");
    expect(statusOf("False", "Verifying")).toBe("pending");
    // Just edited: the condition is about the Gateway before.
    expect(statusOf("True", "ConnectionVerified", 1)).toBe("pending");
  });

  it("is not verified where the controller checks nothing (Bedrock, Vertex AI)", () => {
    expect(statusOf("True", "VerificationSkipped")).toBe("notVerified");
  });
});

it("shows a plan its own runs and target profiles, not another plan's", () => {
  const run = (name: string, workflowRef: string) => ({
    metadata: { name },
    spec: { workflowRef },
  });
  const path = (id: number, workflowRef?: string) => ({
    archetype: { id: 2, name: "Java EE" },
    targetProfile: { id, name: `Profile ${id}` },
    workflow: workflowRef,
    applications: [],
  });
  expect(
    toMigrationPlan(workflow, {
      runs: [run("own", "to-quarkus"), run("other", "replatform")],
      migrationPaths: [path(1, "to-quarkus"), path(2, "replatform"), path(3)],
    })
  ).toMatchObject({
    runCount: 1,
    migrationPaths: [{ targetProfile: { id: 1 } }],
  });
});

describe("what a plan's runs need", () => {
  const bareAgent = { metadata: { name: "migrator" }, spec: { image: "i" } };
  const model = (
    id: string,
    verificationStatus: ModelProjection["verificationStatus"] = "verified"
  ): ModelProjection => ({
    id,
    name: id,
    provider: { id: "p", name: "Provider" },
    model: id,
    verificationStatus,
    isOrganizationDefault: false,
  });
  const models = [model("gpt"), model("claude"), model("down", "unreachable")];
  /** The plan read with a stage for each spec given. */
  const read = (
    specs: Partial<AgentResource["spec"]>[],
    readModels: ModelProjection[] | undefined = models
  ) => {
    const names = specs.map((_, index) => `agent-${index}`);
    const { runBlocker, runModels } = toMigrationPlan(
      {
        ...workflow,
        spec: { stages: names.map((name) => ({ name, agentRef: name })) },
      },
      {
        agents: new Map(
          names.map((name, index) => [
            name,
            { metadata: { name }, spec: { image: "i", ...specs[index] } },
          ])
        ),
        models: readModels,
      }
    );
    return { runBlocker, runModels: runModels?.map(({ id }) => id) };
  };
  const refs = (...names: string[]) => ({
    gateways: names.map((ref) => ({ ref })),
  });

  it("names a model only where an agent leaves it open", () => {
    expect(read([refs("claude"), refs("gpt")])).toEqual({});
    expect(read([{}])).toEqual({ runModels: ["claude", "gpt"] });
    expect(read([refs("gpt", "down"), {}])).toEqual({ runModels: ["gpt"] });
  });

  it("cannot run without a model that fits every agent", () => {
    expect(read([refs("claude"), refs("gpt", "down")])).toEqual({
      runBlocker: { kind: "noModel" },
      runModels: [],
    });
    expect(
      toPlanRunBlocker(workflow, new Map([["migrator", bareAgent]]))
    ).toEqual({ kind: "modelsUnread" });
  });

  it("cannot run without a value for a required parameter", () => {
    const params = [{ name: "target", required: true }];
    expect(read([{ params }]).runBlocker).toEqual({
      kind: "missingParameter",
      agent: { id: "agent-0", name: "agent-0" },
      parameter: "target",
    });
    // An optional parameter, or one with a default, needs no value.
    for (const param of [
      { name: "target" },
      { name: "target", required: true, default: "quarkus" },
    ]) {
      expect(read([{ params: [param] }]).runBlocker).toBeUndefined();
    }
  });
});

it("reads why a test run failed, its verdict and what it pushed", () => {
  expect(
    toAgentTestRun({
      metadata: { name: "migrator-test-1" },
      spec: {
        agentRef: "migrator",
        env: [
          { name: "APP_ID", value: "7" },
          { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
        ],
      },
      status: {
        phase: "Failed",
        conditions: [
          {
            type: "Succeeded",
            status: "False",
            reason: "Failed",
            // As a real Hub answered it.
            message:
              '{"exitCode":1,"outcome":"failed","stopReason":"config: required env var TARGET_BRANCH is not set"}',
          },
          { type: "Verified", status: "False", reason: "VerificationNotRun" },
        ],
        terminationData: {
          push: { status: "noChanges", branch: "main", commits: 0 },
          verification: { status: "notRun", reason: "No plan" },
        },
      },
    })
  ).toMatchObject({
    application: { id: 7 },
    phase: "Failed",
    targetBranch: "konveyor/migration-1",
    failureReason: "config: required env var TARGET_BRANCH is not set",
    verification: { result: "notRun", reason: "No plan" },
    push: { status: "noChanges", branch: "main", commits: 0 },
  });
});
