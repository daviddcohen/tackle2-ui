import type {
  AgentResource,
  AgentRun,
  AgentWorkflow,
  AgentWorkflowRun,
  Gateway,
  SkillCard,
  SkillCollection,
} from "@app/api/agentic/contract";
import { WORKFLOW_RUN_LABEL } from "@app/api/agentic/contract";

import { withStageAgentRuns } from "../observability";

import { fromAgentTestRun } from "./execution-inverse";

import {
  DEFAULT_AGENT_IMAGE,
  DISPLAY_NAME_ANNOTATION,
  controllerOwnedSkills,
  isAgentTestRun,
  toAgent,
  toAgentRunCreate,
  toAgentSpec,
  toAgentTestRun,
  toCreateMetadata,
  toDefaultAgentImage,
  toDisplayName,
  toGatewaySpec,
  toMigrationPlan,
  toModel,
  toNameIndex,
  toPlanRun,
  toPlanRunBlocker,
  toSkill,
  toSkillCardSpec,
  toSkillCollection,
  toSkillCollectionSpec,
  toStageAgentRuns,
  toUpdateTime,
  toVerificationStatus,
  toWorkflowRunCreate,
  toWorkflowSpec,
} from "./index";

// ---------------------------------------------------------------------------
// Fixtures: konveyor.io/v1alpha1 objects as the Hub returns them
// (shapes from api/agentic/contract.ts; names follow api/rest/agent-runs.test.ts)
// ---------------------------------------------------------------------------

const created = "2026-11-02T09:15:00Z";

const gateway: Gateway = {
  apiVersion: "konveyor.io/v1alpha1",
  kind: "Gateway",
  metadata: { name: "claude-sonnet", creationTimestamp: created },
  spec: {
    provider: "anthropic",
    endpoint: "https://api.anthropic.com",
    credentialRef: { secretName: "anthropic-credentials", key: "api-key" },
    model: { name: "claude-sonnet-4-6", contextWindow: 200000, tier: "large" },
  },
  status: {
    observedGeneration: 1,
    connectionVerified: true,
    conditions: [
      {
        type: "Ready",
        status: "True",
        reason: "ConnectionVerified",
        message: "Endpoint https://api.anthropic.com is reachable (HTTP 200)",
        lastTransitionTime: "2026-11-02T09:16:00Z",
      },
    ],
  },
};

const withReady = (
  status: "True" | "False",
  reason: string,
  message = ""
): Gateway => ({
  ...gateway,
  status: {
    connectionVerified: false,
    conditions: [{ type: "Ready", status, reason, message }],
  },
});

const agent: AgentResource = {
  apiVersion: "konveyor.io/v1alpha1",
  kind: "Agent",
  metadata: {
    name: "migrate",
    creationTimestamp: created,
    labels: { "konveyor.io/managed": "true" },
  },
  spec: {
    image: "ghcr.io/ibolton336/agent-java:demo",
    prompt: "You migrate Java EE applications to Quarkus.",
    gateways: [{ ref: "claude-sonnet" }, { ref: "gpt-4o" }],
    skillCards: [{ ref: "ejb-to-cdi" }],
    skillCollections: [{ ref: "quarkus-patterns" }],
    params: [
      {
        name: "dry_run",
        type: "boolean",
        description: "Plan only",
        default: "false",
      },
      { name: "attempts", type: "number", required: true },
    ],
    execution: { maxTurns: 80 },
    gitConfig: { userName: "Konveyor", userEmail: "bot@konveyor.io" },
  },
  status: {
    conditions: [
      { type: "Ready", status: "True", reason: "AllDependenciesReady" },
    ],
  },
};

const inlineCard: SkillCard = {
  metadata: { name: "ejb-to-cdi", creationTimestamp: created },
  spec: {
    displayName: "EJB to CDI conversion patterns",
    description: "Replace stateless EJBs with CDI beans.",
    inline: "---\nname: ejb-to-cdi\ndescription: Replace EJBs\n---\n# Steps",
    type: "skill",
    tags: ["java"],
  },
  status: { deliveryMode: "inline" },
};

const gitCard: SkillCard = {
  metadata: { name: "jakarta-ee" },
  spec: {
    source: "https://github.com/konveyor/rulesets",
    ref: "main",
    subPath: "default/generated/jakarta-ee",
  },
};

const imageCard: SkillCard = {
  metadata: { name: "quarkus-skill" },
  spec: { image: "quay.io/konveyor/skills:latest", subPath: "quarkus" },
};

const collection: SkillCollection = {
  metadata: { name: "quarkus-patterns" },
  spec: {
    skills: [
      { name: "ejb-to-cdi", skillCardRef: "ejb-to-cdi" },
      { name: "panache", source: "https://git.example.com/skills", ref: "v1" },
    ],
  },
  status: { resolvedSkills: ["quarkus-patterns-panache", "ejb-to-cdi"] },
};

const workflow: AgentWorkflow = {
  apiVersion: "konveyor.io/v1alpha1",
  kind: "AgentWorkflow",
  metadata: { name: "migrate-app", creationTimestamp: created },
  spec: {
    guide: "Migrate one application per run.",
    params: [{ name: "application_name", type: "string" }],
    stages: [
      { name: "assess", agentRef: "analyzer", instructions: "Assess the app." },
      {
        name: "migrate",
        agentRef: "migrate",
        instructions: "Apply the changes.",
        execution: { mode: "approve", maxTurns: 40 },
      },
    ],
  },
};

const stageRun = (name: string, phase: AgentRun["status"]): AgentRun => ({
  metadata: {
    name,
    labels: {
      [WORKFLOW_RUN_LABEL]: "ui-x7k2p",
      "konveyor.io/application": "12",
    },
  },
  spec: { agentRef: name.endsWith("assess") ? "analyzer" : "migrate" },
  status: phase,
});

const workflowRun: AgentWorkflowRun = {
  metadata: {
    name: "ui-x7k2p",
    creationTimestamp: created,
    labels: { "konveyor.io/application": "12" },
  },
  spec: {
    workflowRef: "migrate-app",
    env: [
      { name: "APP_ID", value: "12" },
      { name: "TARGET_BRANCH", value: "konveyor/migration-1762074900" },
      { name: "HUB_BASE_URL", value: "http://tackle-hub:8080" },
    ],
  },
  status: {
    phase: "Running",
    currentStage: "migrate",
    startTime: "2026-11-02T09:20:00Z",
    stages: [
      {
        name: "assess",
        phase: "Succeeded",
        agentRunName: "ui-x7k2p-assess",
        agentRef: "analyzer",
        instructions: "Assess the app.",
      },
      {
        name: "migrate",
        phase: "Running",
        agentRunName: "ui-x7k2p-migrate",
        agentRef: "migrate",
        instructions: "Apply the changes.",
        execution: { mode: "approve" },
      },
    ],
  },
};

const agentRuns: AgentRun[] = [
  stageRun("ui-x7k2p-assess", {
    phase: "Succeeded",
    startTime: "2026-11-02T09:20:05Z",
    completionTime: "2026-11-02T09:24:00Z",
    terminationData: { outcome: "succeeded", stopReason: "end_turn" },
  }),
  stageRun("ui-x7k2p-migrate", {
    phase: "Running",
    startTime: "2026-11-02T09:24:10Z",
  }),
];

// ---------------------------------------------------------------------------

describe("common", () => {
  it("reads the display name from the create-time annotation", () => {
    expect(
      toDisplayName({
        name: "code-migrator",
        annotations: { [DISPLAY_NAME_ANNOTATION]: " Code Migrator " },
      })
    ).toBe("Code Migrator");
    expect(toDisplayName({ name: "code-migrator" })).toBe("code-migrator");
    expect(
      toDisplayName({
        name: "code-migrator",
        annotations: { [DISPLAY_NAME_ANNOTATION]: "  " },
      })
    ).toBe("code-migrator");
  });

  it("writes the resource name and the annotation on create", () => {
    expect(toCreateMetadata(" Code Migrator ")).toEqual({
      name: "code-migrator",
      annotations: { [DISPLAY_NAME_ANNOTATION]: "Code Migrator" },
    });
    expect(() => toCreateMetadata("!!!")).toThrow("resource name");
  });

  it("takes the update time from the latest spec write", () => {
    expect(
      toUpdateTime({
        name: "a",
        managedFields: [
          { manager: "hub", operation: "Update", time: "2026-11-02T10:00:00Z" },
          {
            manager: "controller",
            operation: "Update",
            subresource: "status",
            time: "2026-11-03T10:00:00Z",
          },
          { manager: "hub", operation: "Update", time: "2026-11-01T10:00:00Z" },
        ],
      })
    ).toBe("2026-11-02T10:00:00Z");
    expect(toUpdateTime({ name: "a" })).toBeUndefined();
  });
});

describe("Gateway -> Model", () => {
  it("maps a verified Gateway", () => {
    expect(toModel(gateway)).toEqual({
      id: "claude-sonnet",
      name: "claude-sonnet",
      description: undefined,
      provider: { id: "anthropic", name: "anthropic" },
      model: "claude-sonnet-4-6",
      endpoint: "https://api.anthropic.com",
      credential: undefined,
      verificationStatus: "verified",
      lastVerified: "2026-11-02T09:16:00Z",
      statusReason:
        "Endpoint https://api.anthropic.com is reachable (HTTP 200)",
      isOrganizationDefault: false,
    });
  });

  it("derives the verification state from the Ready condition", () => {
    expect(toVerificationStatus({ ...gateway, status: undefined })).toBe(
      "pending"
    );
    expect(toVerificationStatus(withReady("False", "Verifying"))).toBe(
      "pending"
    );
    expect(
      toVerificationStatus(withReady("False", "AuthenticationFailed"))
    ).toBe("unreachable");
    expect(
      toVerificationStatus(withReady("False", "CredentialSecretNotFound"))
    ).toBe("unreachable");
    // Bedrock and Vertex AI are not probed: usable, but nothing was checked.
    expect(toVerificationStatus(withReady("True", "VerificationSkipped"))).toBe(
      "notVerified"
    );
    expect(toVerificationStatus(withReady("True", "ConnectionVerified"))).toBe(
      "verified"
    );
    expect(
      toModel(withReady("False", "Verifying")).lastVerified
    ).toBeUndefined();
  });

  it("writes a spec that keeps the credential and context window", () => {
    expect(
      toGatewaySpec(
        {
          name: "claude-sonnet",
          description: "dropped",
          provider: { id: "anthropic" },
          model: "claude-opus-4-1",
          credential: { id: 601 },
        },
        gateway.spec
      )
    ).toEqual({
      provider: "anthropic",
      endpoint: "https://api.anthropic.com",
      credentialRef: { secretName: "anthropic-credentials", key: "api-key" },
      model: { name: "claude-opus-4-1", contextWindow: 200000, tier: "large" },
    });
  });

  it("requires an endpoint", () => {
    expect(() =>
      toGatewaySpec(
        { name: "m", provider: { id: "openai" }, model: "gpt-4o" },
        {
          credentialRef: { secretName: "openai" },
          model: { contextWindow: 128000 },
        }
      )
    ).toThrow("endpoint");
  });
});

describe("Agent", () => {
  const skillNames = toNameIndex([toSkill(inlineCard)]);

  it("maps an Agent CRD with documented defaults", () => {
    expect(toAgent(agent, { skills: skillNames })).toEqual({
      id: "migrate",
      name: "migrate",
      description: "",
      model: { id: "claude-sonnet", name: "claude-sonnet" },
      skills: [{ id: "ejb-to-cdi", name: "EJB to CDI conversion patterns" }],
      skillCollections: [{ id: "quarkus-patterns", name: "quarkus-patterns" }],
      prompt: "You migrate Java EE applications to Quarkus.",
      capabilities: [],
      parameters: [
        {
          name: "dry_run",
          type: "boolean",
          description: "Plan only",
          defaultValue: "false",
        },
        {
          name: "attempts",
          type: "number",
          description: "",
          defaultValue: undefined,
        },
      ],
      readiness: { ready: true },
      operatorManaged: false,
      createTime: created,
      updateTime: undefined,
    });
  });

  it("maps an Agent without gateways to an empty Model ref", () => {
    const bare: AgentResource = {
      metadata: { name: "bare" },
      spec: { image: "agent:1" },
    };
    expect(toAgent(bare)).toMatchObject({
      model: { id: "", name: "" },
      skills: [],
      parameters: [],
      prompt: "",
    });
  });

  it("writes a spec over the current one without losing CRD-only fields", () => {
    const spec = toAgentSpec(
      {
        name: "migrate",
        description: "dropped",
        model: { id: "granite" },
        skills: [{ id: "jakarta-ee" }],
        skillCollections: [],
        prompt: "New prompt",
        capabilities: ["dropped"],
        parameters: [
          {
            name: "attempts",
            type: "number",
            description: "",
            defaultValue: "3",
          },
        ],
      },
      agent.spec
    );
    expect(spec).toEqual({
      image: "ghcr.io/ibolton336/agent-java:demo",
      prompt: "New prompt",
      gateways: [{ ref: "granite" }, { ref: "gpt-4o" }],
      skillCards: [{ ref: "jakarta-ee" }],
      skillCollections: [],
      params: [
        {
          name: "attempts",
          type: "number",
          description: undefined,
          // `required` + a default is rejected by the controller's CEL rule:
          // the default makes the parameter optional.
          default: "3",
          required: undefined,
        },
      ],
      execution: { maxTurns: 80 },
      gitConfig: { userName: "Konveyor", userEmail: "bot@konveyor.io" },
    });
  });

  it("does not duplicate a gateway the request moves to the front", () => {
    const spec = toAgentSpec(
      {
        name: "migrate",
        description: "",
        model: { id: "gpt-4o" },
        skills: [],
        skillCollections: [],
        prompt: "",
        capabilities: [],
        parameters: [],
      },
      agent.spec
    );
    expect(spec.gateways).toEqual([{ ref: "gpt-4o" }]);
  });
});

describe("AgentRun -> Agent test run", () => {
  const testRun: AgentRun = {
    metadata: {
      name: "ui-abc12",
      creationTimestamp: created,
      labels: { "konveyor.io/application": "7" },
    },
    spec: {
      agentRef: "migrate",
      instructions: "Upgrade to Jakarta EE 10",
      env: [{ name: "APP_ID", value: "7" }],
    },
    status: { phase: "Running", startTime: "2026-11-02T10:00:00Z" },
  };

  it("maps a test run and resolves the application name", () => {
    expect(
      toAgentTestRun(testRun, {
        applications: new Map([[7, "Partner Portal"]]),
      })
    ).toEqual({
      id: "ui-abc12",
      name: "ui-abc12",
      agent: { id: "migrate", name: "migrate" },
      application: { id: 7, name: "Partner Portal" },
      task: "Upgrade to Jakarta EE 10",
      phase: "Running",
      startedAt: "2026-11-02T10:00:00Z",
      createdAt: created,
    });
  });

  it("gives no start to a run that failed before its pod", () => {
    // InvalidGateway: the controller fails the run before any Sandbox, with
    // no start time. Its creation time only orders it in a list.
    const neverStarted = toAgentTestRun({
      ...testRun,
      status: {
        phase: "Failed",
        conditions: [
          {
            type: "Succeeded",
            status: "False",
            reason: "InvalidGateway",
            message: 'gateway "other" is not listed in agent spec.gateways',
          },
        ],
      },
    });
    expect(neverStarted).not.toHaveProperty("startedAt");
    expect(neverStarted.createdAt).toBe(created);
  });

  it("falls back to APP_ID, then leaves the application out", () => {
    const unlabeled = { ...testRun, metadata: { name: "ui-abc12" } };
    expect(toAgentTestRun(unlabeled).application).toEqual({
      id: 7,
      name: "#7",
    });
    const bare = toAgentTestRun({
      ...unlabeled,
      spec: { agentRef: "migrate" },
    });
    expect(bare).not.toHaveProperty("application");
    expect(bare).toMatchObject({ phase: "Running" });
  });

  it("reads the branch it pushes to and why it failed, as the harness says", () => {
    // The env carries the branch; the reason is the real Hub's condition
    // JSON (from a run that had sent none).
    const failed = toAgentTestRun({
      ...testRun,
      spec: {
        ...testRun.spec,
        env: [
          { name: "APP_ID", value: "7" },
          { name: "TARGET_BRANCH", value: "konveyor/migration-1796041261" },
        ],
      },
      status: {
        phase: "Failed",
        conditions: [
          {
            type: "Succeeded",
            status: "False",
            reason: "Failed",
            message:
              '{"exitCode":1,"outcome":"failed","stopReason":"config: required env var TARGET_BRANCH is not set"}',
            lastTransitionTime: "2026-11-30T12:21:01Z",
          },
        ],
      },
    });
    expect(failed).toMatchObject({
      phase: "Failed",
      targetBranch: "konveyor/migration-1796041261",
      failureReason: "config: required env var TARGET_BRANCH is not set",
    });
    // A run that has not failed has no reason; one with no branch, no branch.
    expect(toAgentTestRun(testRun)).not.toHaveProperty("failureReason");
    expect(toAgentTestRun(testRun)).not.toHaveProperty("targetBranch");
  });

  it("reads the verdict on the tree it pushed once it ended", () => {
    const ended = toAgentTestRun({
      ...testRun,
      status: {
        phase: "Succeeded",
        startTime: "2026-11-02T10:00:00Z",
        conditions: [
          { type: "Succeeded", status: "True", reason: "Succeeded" },
          {
            type: "Verified",
            status: "False",
            reason: "VerificationNotRun",
            message:
              "No verification command ran, so the pushed tree is unverified: docs/plan.md has no ## Verification section. status.terminationData.verification.commands records each command and its exit code",
          },
        ],
        terminationData: {
          verification: {
            status: "notRun",
            reason: "docs/plan.md has no ## Verification section",
          },
        },
      },
    });
    expect(ended.verification).toEqual({
      result: "notRun",
      reason: "docs/plan.md has no ## Verification section",
    });
    expect(toAgentTestRun(fromAgentTestRun(ended)).verification).toEqual(
      ended.verification
    );
    expect(toAgentTestRun(testRun)).not.toHaveProperty("verification");
  });

  it("tells test runs from workflow stage runs", () => {
    expect(isAgentTestRun(testRun)).toBe(true);
    expect(isAgentTestRun(agentRuns[0])).toBe(false);
  });

  it("builds the AgentRun a test run creates", () => {
    expect(
      toAgentRunCreate(
        { agentId: "migrate", applicationId: 7, task: "Go" },
        "migrate-test-abc"
      )
    ).toEqual({
      metadata: {
        name: "migrate-test-abc",
        labels: { "konveyor.io/application": "7" },
      },
      spec: {
        agentRef: "migrate",
        instructions: "Go",
        env: [{ name: "APP_ID", value: "7" }],
      },
    });
  });

  it("names a test run by its proposed display name, else its AgentRun name", () => {
    expect(
      toAgentTestRun({
        ...testRun,
        status: { ...testRun.status, displayName: " Smoke test " },
      }).name
    ).toBe("Smoke test");
  });

  it("sends added skills only while the Hub takes them", () => {
    const request = {
      agentId: "migrate",
      applicationId: 7,
      task: "Go",
      addedSkills: [{ id: "quarkus" }],
    };
    expect(
      toAgentRunCreate(request, "n", { addedSkills: true }).spec.skillCards
    ).toEqual([{ ref: "quarkus" }]);
    expect(toAgentRunCreate(request, "n").spec).not.toHaveProperty(
      "skillCards"
    );
  });
});

describe("SkillCard -> Skill", () => {
  it("maps each source kind", () => {
    expect(toSkill(inlineCard)).toEqual({
      id: "ejb-to-cdi",
      name: "EJB to CDI conversion patterns",
      description: "Replace stateless EJBs with CDI beans.",
      sourceType: "inline",
      content: inlineCard.spec.inline,
      repoUrl: undefined,
      repoBranch: undefined,
      repoPath: undefined,
      imageRef: undefined,
      loadPolicy: "skill",
      associations: undefined,
      operatorManaged: false,
      createTime: created,
      updateTime: undefined,
    });
    expect(toSkill(gitCard)).toMatchObject({
      name: "jakarta-ee",
      description: "",
      sourceType: "git",
      repoUrl: "https://github.com/konveyor/rulesets",
      repoBranch: "main",
      repoPath: "default/generated/jakarta-ee",
    });
    expect(toSkill(imageCard)).toMatchObject({
      sourceType: "oci",
      imageRef: "quay.io/konveyor/skills:latest",
      repoPath: "quarkus",
    });
  });

  it("marks the cards a collection generates from its image", () => {
    const generated = toSkill({
      ...imageCard,
      metadata: {
        name: "bundle-plan",
        labels: { "konveyor.io/skillcollection": "bundle" },
      },
    });
    expect(generated.generatedBy).toBe("bundle");
    expect(toSkill(imageCard)).not.toHaveProperty("generatedBy");
  });

  it("maps spec.type to the load policy, absent as skill", () => {
    expect(toSkill(gitCard).loadPolicy).toBe("skill");
    expect(
      toSkill({ ...gitCard, spec: { ...gitCard.spec, type: "rule" } })
        .loadPolicy
    ).toBe("rule");
    expect(toSkill(inlineCard).loadPolicy).toBe("skill");
  });

  it("writes the load policy to spec.type only when it changes", () => {
    const request = {
      name: "Rules",
      description: "",
      sourceType: "git" as const,
      repoUrl: "https://github.com/konveyor/rulesets",
    };
    // A card without a type keeps it absent for "skill" or no policy.
    expect(
      toSkillCardSpec({ ...request, loadPolicy: "skill" }, gitCard.spec)
    ).not.toHaveProperty("type");
    expect(toSkillCardSpec(request, gitCard.spec)).not.toHaveProperty("type");
    expect(
      toSkillCardSpec({ ...request, loadPolicy: "rule" }, gitCard.spec).type
    ).toBe("rule");
    // A card with a type: a request without a policy keeps it, a policy
    // replaces it.
    const ruleCard = { ...gitCard.spec, type: "rule" as const };
    expect(toSkillCardSpec(request, ruleCard).type).toBe("rule");
    expect(
      toSkillCardSpec({ ...request, loadPolicy: "skill" }, ruleCard).type
    ).toBe("skill");
    expect(toSkillCardSpec({ ...request, loadPolicy: "rule" }).type).toBe(
      "rule"
    );
  });

  it("derives agent associations from Agent.spec.skillCards", () => {
    expect(toSkill(inlineCard, [agent]).associations).toEqual([
      { scope: "agent", resource: { id: "migrate", name: "migrate" } },
    ]);
    expect(toSkill(gitCard, [agent]).associations).toEqual([]);
  });

  it("writes exactly one source and keeps CRD-only fields", () => {
    expect(
      toSkillCardSpec(
        {
          name: "EJB to CDI",
          description: "",
          sourceType: "git",
          repoUrl: "https://git.example.com/skills",
          repoBranch: "",
          repoPath: "/skills/ejb/",
        },
        inlineCard.spec
      )
    ).toEqual({
      type: "skill",
      tags: ["java"],
      version: undefined,
      displayName: "EJB to CDI",
      description: undefined,
      source: "https://git.example.com/skills",
      ref: undefined,
      subPath: "skills/ejb",
    });
  });

  it("writes an image card's directory to subPath and treats '/' as the root", () => {
    const oci = {
      name: "Quarkus",
      description: "d",
      sourceType: "oci" as const,
      imageRef: "quay.io/konveyor/skills:2",
    };
    expect(
      toSkillCardSpec({ ...oci, repoPath: "quarkus" }, imageCard.spec)
    ).toMatchObject({ image: "quay.io/konveyor/skills:2", subPath: "quarkus" });
    expect(toSkillCardSpec({ ...oci, repoPath: "/plan/" })).toMatchObject({
      image: "quay.io/konveyor/skills:2",
      subPath: "plan",
    });
    // Cleared: the skill is at the image root.
    expect(
      toSkillCardSpec({ ...oci, repoPath: "" }, imageCard.spec)
    ).not.toHaveProperty("subPath", expect.anything());
    // A Git card's subPath does not carry over to an image.
    expect(toSkillCardSpec(oci, gitCard.spec).subPath).toBeUndefined();
    expect(
      toSkillCardSpec({
        name: "Rules",
        description: "",
        sourceType: "git",
        repoUrl: "https://git.example.com/r",
        repoPath: "/",
      }).subPath
    ).toBeUndefined();
    expect(
      toSkillCardSpec({ name: "x", description: "", sourceType: "inline" })
    ).toMatchObject({ inline: "" });
  });
});

describe("SkillCollection", () => {
  it("lists skillCardRef members and resolved cards once", () => {
    expect(
      toSkillCollection(collection, toNameIndex([toSkill(inlineCard)]))
    ).toEqual({
      id: "quarkus-patterns",
      name: "quarkus-patterns",
      description: "",
      skills: [
        { id: "ejb-to-cdi", name: "EJB to CDI conversion patterns" },
        { id: "quarkus-patterns-panache", name: "quarkus-patterns-panache" },
      ],
      sourceEntries: [
        {
          name: "panache",
          sourceType: "git",
          location: "https://git.example.com/skills",
        },
      ],
      operatorManaged: false,
    });
  });

  it("lists image and source entries as members with no skill", () => {
    const gitops: SkillCollection = {
      metadata: { name: "gitops", generation: 2 },
      spec: {
        skills: [
          { name: "plan", image: "quay.io/konveyor/skills:latest" },
          { name: "rules", source: "https://github.com/org/skills" },
        ],
      },
      status: {
        conditions: [
          {
            type: "Ready",
            status: "False",
            reason: "SkillsNotReady",
            message: 'SkillCard "x" is not Ready',
            observedGeneration: 2,
            lastTransitionTime: created,
          },
        ],
      },
    };
    const mapped = toSkillCollection(gitops);
    expect(mapped.skills).toEqual([]);
    expect(mapped.sourceEntries).toEqual([
      {
        name: "plan",
        sourceType: "oci",
        location: "quay.io/konveyor/skills:latest",
      },
      {
        name: "rules",
        sourceType: "git",
        location: "https://github.com/org/skills",
      },
    ]);
    expect(mapped.readiness).toEqual({
      ready: false,
      message: 'SkillCard "x" is not Ready',
    });
  });

  it("reads a collection whose image is still being read as enumerating, not as not ready", () => {
    const readyWith = (reason: string, message: string) =>
      toSkillCollection({
        metadata: { name: "bundle", generation: 1 },
        spec: { image: "quay.io/konveyor/skills:latest" },
        status: {
          conditions: [
            {
              type: "Ready",
              status: "False",
              reason,
              message,
              observedGeneration: 1,
              lastTransitionTime: created,
            },
          ],
        },
      });
    const enumerating = readyWith(
      "Enumerating",
      "Reading the skills in quay.io/konveyor/skills:latest"
    );
    expect(enumerating.isEnumerating).toBe(true);
    expect(enumerating.readiness).toBeUndefined();

    const failed = readyWith("EnumerationFailed", "image not found");
    expect(failed).not.toHaveProperty("isEnumerating");
    expect(failed.readiness).toEqual({
      ready: false,
      message: "image not found",
    });
  });

  it("reads the image a collection enumerates", () => {
    const bundle = toSkillCollection({
      metadata: { name: "bundle" },
      spec: { image: "quay.io/konveyor/skills:latest" },
      status: { resolvedSkills: ["bundle-plan"] },
    });
    expect(bundle.image).toBe("quay.io/konveyor/skills:latest");
    expect(bundle.skills).toEqual([{ id: "bundle-plan", name: "bundle-plan" }]);
    expect(toSkillCollection(collection)).not.toHaveProperty("image");
  });

  it("reads a Ready collection as ready, and one with only cards as having no entries", () => {
    const ready = toSkillCollection({
      metadata: { name: "c" },
      spec: { skills: [{ name: "a", skillCardRef: "a" }] },
      status: {
        conditions: [
          {
            type: "Ready",
            status: "True",
            reason: "AllSkillsResolved",
            message: "",
            lastTransitionTime: created,
          },
        ],
      },
    });
    expect(ready.readiness).toEqual({ ready: true });
    expect(ready).not.toHaveProperty("sourceEntries");
  });

  it("writes skillCardRef entries and keeps source entries", () => {
    expect(
      toSkillCollectionSpec(
        {
          name: "quarkus-patterns",
          description: "",
          skills: [{ id: "jakarta-ee" }],
        },
        collection.spec
      )
    ).toEqual({
      skills: [
        {
          name: "panache",
          source: "https://git.example.com/skills",
          ref: "v1",
        },
        { name: "jakarta-ee", skillCardRef: "jakarta-ee" },
      ],
    });
  });

  it("does not write controller-owned members back as skillCardRef entries", () => {
    const owned = controllerOwnedSkills(collection);
    expect(owned).toEqual(["quarkus-patterns-panache"]);
    // An unchanged save sends back every listed member: same entries, no
    // duplicate (kept source entries come first).
    const unchanged = toSkillCollection(collection);
    const spec = toSkillCollectionSpec(
      {
        name: unchanged.name,
        description: unchanged.description,
        skills: unchanged.skills.map(({ id }) => ({ id })),
      },
      collection.spec,
      owned
    );
    expect(spec.skills).toHaveLength(collection.spec.skills?.length ?? 0);
    expect(spec.skills).toEqual(
      expect.arrayContaining(collection.spec.skills ?? [])
    );
  });

  it("refuses to edit the members of an enumerated collection", () => {
    expect(() =>
      toSkillCollectionSpec(
        { name: "c", description: "", skills: [] },
        { image: "quay.io/konveyor/skills:latest" }
      )
    ).toThrow();
  });
});

describe("AgentWorkflow -> Migration Plan", () => {
  it("maps stages in order and counts runs client-side", () => {
    expect(toMigrationPlan(workflow, { runs: [workflowRun] })).toEqual({
      id: "migrate-app",
      name: "migrate-app",
      description: "",
      stages: [
        {
          id: "assess",
          name: "assess",
          agent: { id: "analyzer", name: "analyzer" },
          instructions: "Assess the app.",
          requiresApproval: false,
          order: 1,
        },
        {
          id: "migrate",
          name: "migrate",
          agent: { id: "migrate", name: "migrate" },
          instructions: "Apply the changes.",
          requiresApproval: true,
          order: 2,
        },
      ],
      migrationPaths: undefined,
      applicationImpact: undefined,
      runCount: 1,
      operatorManaged: false,
      createTime: created,
      updateTime: undefined,
    });
    expect(toMigrationPlan(workflow).runCount).toBeUndefined();
  });

  it("names the first stage Agent without a Model as what blocks a run", () => {
    const withoutModel = (name: string): AgentResource => ({
      ...agent,
      metadata: { name },
      spec: { ...agent.spec, gateways: [], params: [] },
    });
    // "analyzer" (stage 1) is not known: only Agents read are checked.
    const agents = new Map([
      ["migrate", withoutModel("migrate")],
      ["verifier", withoutModel("verifier")],
    ]);
    expect(toMigrationPlan(workflow, { agents }).runBlocker).toEqual({
      kind: "noModel",
      agent: { id: "migrate", name: "migrate" },
    });
    const runnable: AgentResource = {
      ...agent,
      spec: { ...agent.spec, gateways: [{ ref: "claude-sonnet" }], params: [] },
    };
    expect(
      toMigrationPlan(workflow, { agents: new Map([["migrate", runnable]]) })
        .runBlocker
    ).toBeUndefined();
    expect(toMigrationPlan(workflow).runBlocker).toBeUndefined();
  });

  it("names a stage Agent with several Models, which the run does not pick", () => {
    // The fixture Agent declares two gateways: the controller fails the
    // stage (InvalidGateway) unless the run sets spec.gateway.
    const agents = new Map([["migrate", agent]]);
    const params = { attempts: "3" };
    expect(toPlanRunBlocker(workflow, agents, { params })).toEqual({
      kind: "severalModels",
      agent: { id: "migrate", name: "migrate" },
      models: ["claude-sonnet", "gpt-4o"],
    });
    expect(
      toPlanRunBlocker(workflow, agents, { model: true, params })
    ).toBeUndefined();
  });

  it("names a missing parameter before the Model, as the controller checks them", () => {
    // The controller validates the parameters (InvalidParams) before the
    // Gateway (InvalidGateway), so a run fails on the parameter first.
    // The fixture Agent has several Models and a required `attempts`.
    const missingAttempts = {
      kind: "missingParameter",
      agent: { id: "migrate", name: "migrate" },
      parameter: "attempts",
    };
    expect(
      toMigrationPlan(workflow, { agents: new Map([["migrate", agent]]) })
        .runBlocker
    ).toEqual(missingAttempts);
    const withoutModel: AgentResource = {
      ...agent,
      spec: { ...agent.spec, gateways: [] },
    };
    expect(
      toMigrationPlan(workflow, {
        agents: new Map([["migrate", withoutModel]]),
      }).runBlocker
    ).toEqual(missingAttempts);
  });

  it("names a required stage Agent parameter without a default, until the run sets it", () => {
    const withParams = (params: AgentResource["spec"]["params"]) =>
      new Map([
        [
          "migrate",
          {
            ...agent,
            spec: {
              ...agent.spec,
              gateways: [{ ref: "claude-sonnet" }],
              params,
            },
          },
        ],
      ]);
    // `attempts` is required and has no default; `dry_run` has one.
    expect(
      toMigrationPlan(workflow, { agents: withParams(agent.spec.params) })
        .runBlocker
    ).toEqual({
      kind: "missingParameter",
      agent: { id: "migrate", name: "migrate" },
      parameter: "attempts",
    });
    expect(
      toPlanRunBlocker(workflow, withParams(agent.spec.params), {
        params: { attempts: "3" },
      })
    ).toBeUndefined();
    // An empty default is no default, for the controller too.
    expect(
      toMigrationPlan(workflow, {
        agents: withParams([{ name: "version", required: true, default: "" }]),
      }).runBlocker
    ).toMatchObject({ kind: "missingParameter", parameter: "version" });
    expect(
      toMigrationPlan(workflow, {
        agents: withParams([{ name: "version", default: "3" }]),
      }).runBlocker
    ).toBeUndefined();
  });

  it("writes stages: kept ids, new unique names, approval as execution mode", () => {
    expect(
      toWorkflowSpec(
        {
          name: "migrate-app",
          description: "dropped",
          stages: [
            {
              id: "migrate",
              name: "migrate",
              agent: { id: "migrate" },
              instructions: "Apply the changes.",
              requiresApproval: false,
            },
            {
              name: "Migrate",
              agent: { id: "verifier" },
              instructions: "",
              requiresApproval: true,
            },
            {
              id: "assess",
              name: "assess",
              agent: { id: "analyzer" },
              instructions: "Assess the app.",
              requiresApproval: false,
            },
          ],
        },
        workflow.spec
      )
    ).toEqual({
      guide: "Migrate one application per run.",
      params: [{ name: "application_name", type: "string" }],
      stages: [
        {
          name: "migrate",
          agentRef: "migrate",
          instructions: "Apply the changes.",
          execution: { maxTurns: 40, mode: undefined },
        },
        {
          name: "migrate-2",
          agentRef: "verifier",
          instructions: undefined,
          execution: { mode: "approve" },
        },
        {
          name: "assess",
          agentRef: "analyzer",
          instructions: "Assess the app.",
          execution: undefined,
        },
      ],
    });
  });
});

describe("AgentWorkflowRun -> Plan run", () => {
  it("maps the run snapshot, its application and stage timing", () => {
    const applicationNames = new Map([[12, "Customer Portal"]]);
    // The stage times come from the stage AgentRuns, read apart.
    const stageAgentRuns = toStageAgentRuns(
      [workflowRun],
      new Map(agentRuns.map((run) => [run.metadata.name!, run])),
      { applicationNames }
    );
    expect(
      withStageAgentRuns(
        toPlanRun([workflowRun], { applicationNames }),
        stageAgentRuns
      )
    ).toEqual({
      id: "ui-x7k2p",
      name: "ui-x7k2p",
      planId: "migrate-app",
      planName: "migrate-app",
      applications: [{ id: 12, name: "Customer Portal" }],
      status: "Running",
      targetBranch: "konveyor/migration-1762074900",
      startedAt: "2026-11-02T09:20:00Z",
      completedAt: undefined,
      stageRuns: [
        {
          stageId: "assess",
          name: "assess",
          agent: { id: "analyzer", name: "analyzer" },
          instructions: "Assess the app.",
          requiresApproval: false,
          order: 1,
          status: "Succeeded",
          startedAt: "2026-11-02T09:20:05Z",
          completedAt: "2026-11-02T09:24:00Z",
          approvedAt: undefined,
          output: undefined,
          commits: undefined,
          applicationStatuses: [
            { applicationId: 12, status: "Succeeded", runEnded: false },
          ],
        },
        {
          stageId: "migrate",
          name: "migrate",
          agent: { id: "migrate", name: "migrate" },
          instructions: "Apply the changes.",
          requiresApproval: true,
          order: 2,
          status: "Running",
          startedAt: "2026-11-02T09:24:10Z",
          completedAt: undefined,
          approvedAt: undefined,
          output: undefined,
          commits: undefined,
          applicationStatuses: [
            { applicationId: 12, status: "Running", runEnded: false },
          ],
        },
      ],
      skills: undefined,
      excludedSkills: undefined,
      targetProfiles: undefined,
    });
  });

  it("maps a run the controller has not reconciled yet", () => {
    const fresh: AgentWorkflowRun = {
      metadata: { name: "ui-new01", creationTimestamp: created },
      spec: { workflowRef: "migrate-app" },
    };
    expect(toPlanRun([fresh])).toMatchObject({
      status: "Pending",
      applications: [],
      targetBranch: "",
      startedAt: created,
      stageRuns: [],
    });
  });

  it("builds the workflow run one application of a plan run creates", () => {
    expect(
      toWorkflowRunCreate({
        planRunId: "migrate-app-mhx1",
        workflowRef: "migrate-app",
        applicationId: 12,
        targetBranch: "konveyor/migration-1",
      })
    ).toEqual({
      metadata: {
        name: "migrate-app-mhx1-12",
        labels: {
          "konveyor.io/planrun": "migrate-app-mhx1",
          "konveyor.io/application": "12",
        },
      },
      spec: {
        workflowRef: "migrate-app",
        env: [
          { name: "APP_ID", value: "12" },
          { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
        ],
      },
    });
  });

  it("sends the target profile and exclusions only while the Hub takes them", () => {
    const start = {
      planRunId: "r",
      workflowRef: "migrate-app",
      applicationId: 12,
      targetBranch: "b",
      targetProfile: { id: 3, archetypeId: 2 },
      excludedSkills: ["quarkus"],
    };
    expect(toWorkflowRunCreate(start).spec).toEqual({
      workflowRef: "migrate-app",
      env: [
        { name: "APP_ID", value: "12" },
        { name: "TARGET_BRANCH", value: "b" },
      ],
    });
    expect(
      toWorkflowRunCreate(start, { targetProfiles: true, exclusions: true })
        .spec
    ).toMatchObject({
      targetProfile: { id: 3 },
      archetype: { id: 2 },
      skills: { exclude: [{ ref: "quarkus" }] },
    });
    expect(
      toWorkflowRunCreate(
        { ...start, targetProfile: null },
        { targetProfiles: true }
      ).spec
    ).toMatchObject({ targetProfile: null });
  });
});

// ---------------------------------------------------------------------------
// Writer hardening: unknown fields, CRD validation rules, entry names, renames
// ---------------------------------------------------------------------------

const OPERATOR_LABELS = {
  "app.kubernetes.io/managed-by": "agentic-controller-defaults",
};

describe("writers keep spec fields this contract does not know", () => {
  // A field a newer controller adds: the Hub replaces the whole spec on PUT,
  // so a writer that rebuilt the spec field by field would drop it.
  const future = { futureField: { enabled: true } };

  it("Gateway", () => {
    const base = { ...gateway.spec, ...future };
    expect(
      toGatewaySpec(
        { name: "claude-sonnet", provider: { id: "anthropic" }, model: "m" },
        base
      )
    ).toMatchObject(future);
  });

  it("SkillCard, and only one source survives a source change", () => {
    const base = { ...imageCard.spec, ...future };
    const spec = toSkillCardSpec(
      { name: "Q", description: "", sourceType: "inline", content: "x" },
      base
    );
    expect(spec).toMatchObject({ ...future, inline: "x" });
    expect(spec.image).toBeUndefined();
    expect(spec.subPath).toBeUndefined();
  });

  it("AgentWorkflow, at spec and stage level", () => {
    const base = {
      ...workflow.spec,
      ...future,
      stages: workflow.spec.stages.map((stage) => ({ ...stage, ...future })),
    };
    const spec = toWorkflowSpec(
      {
        name: "migrate-app",
        description: "",
        stages: [
          {
            id: "assess",
            name: "assess",
            agent: { id: "analyzer" },
            instructions: "Assess the app.",
            requiresApproval: false,
          },
          {
            name: "New stage",
            agent: { id: "migrate" },
            instructions: "",
            requiresApproval: false,
          },
        ],
      },
      base
    );
    expect(spec).toMatchObject(future);
    expect(spec.stages[0]).toMatchObject(future);
    expect(spec.stages[1]).not.toHaveProperty("futureField");
  });

  it("Agent parameters", () => {
    const spec = toAgentSpec(
      {
        name: "migrate",
        description: "",
        model: { id: "claude-sonnet" },
        skills: [],
        skillCollections: [],
        prompt: "",
        capabilities: [],
        parameters: [
          {
            name: "dry_run",
            type: "boolean",
            description: "",
            defaultValue: "",
          },
        ],
      },
      { image: "i", params: [{ name: "dry_run", ...future }] }
    );
    expect(spec.params?.[0]).toMatchObject(future);
  });
});

describe("Agent parameters stay valid for the controller", () => {
  const write = (
    defaultValue: string | undefined,
    current: AgentResource["spec"]["params"]
  ) =>
    toAgentSpec(
      {
        name: "a",
        description: "",
        model: { id: "" },
        skills: [],
        skillCollections: [],
        prompt: "",
        capabilities: [],
        parameters: [
          { name: "x", type: "string", description: "", defaultValue },
        ],
      },
      { image: "i", params: current }
    ).params?.[0];

  it("keeps required when there is no default", () => {
    expect(write(undefined, [{ name: "x", required: true }])).toMatchObject({
      required: true,
    });
    expect(write("", [{ name: "x", required: true }])).toMatchObject({
      required: true,
      default: undefined,
    });
  });

  it("drops required when a default is set (CEL: a required parameter cannot have a default)", () => {
    const param = write("v", [{ name: "x", required: true }]);
    expect(param).toMatchObject({ default: "v" });
    expect(param?.required).toBeUndefined();
  });
});

describe("Skill collection entries", () => {
  it("keep their names and positions; new cards are appended", () => {
    const base = {
      version: "1",
      skills: [
        { name: "my-alias", skillCardRef: "plan" },
        { name: "bundle", image: "quay.io/k/skills:1", subPath: "a" },
        { name: "verify", skillCardRef: "verify" },
      ],
    };
    expect(
      toSkillCollectionSpec(
        {
          name: "c",
          description: "",
          skills: [{ id: "execute" }, { id: "verify" }, { id: "plan" }],
        },
        base
      )
    ).toEqual({
      version: "1",
      skills: [
        { name: "my-alias", skillCardRef: "plan" },
        { name: "bundle", image: "quay.io/k/skills:1", subPath: "a" },
        { name: "verify", skillCardRef: "verify" },
        { name: "execute", skillCardRef: "execute" },
      ],
    });
  });

  it("drop a removed card's entry and name a new entry uniquely", () => {
    const base = {
      skills: [
        { name: "plan", source: "https://git.example.com/s" },
        { name: "old", skillCardRef: "old" },
      ],
    };
    expect(
      toSkillCollectionSpec(
        { name: "c", description: "", skills: [{ id: "plan" }] },
        base
      ).skills
    ).toEqual([
      { name: "plan", source: "https://git.example.com/s" },
      { name: "plan-2", skillCardRef: "plan" },
    ]);
  });
});

describe("operator-managed objects", () => {
  it("are flagged from the managed-by label", () => {
    const labelled = <T extends { metadata: object }>(o: T): T => ({
      ...o,
      metadata: { ...o.metadata, labels: OPERATOR_LABELS },
    });
    expect(toAgent(labelled(agent)).operatorManaged).toBe(true);
    expect(toSkill(labelled(inlineCard)).operatorManaged).toBe(true);
    expect(toSkillCollection(labelled(collection)).operatorManaged).toBe(true);
    expect(toMigrationPlan(labelled(workflow)).operatorManaged).toBe(true);
    // konveyor.io/managed=true only says the Hub lists it, not who owns it.
    expect(toAgent(agent).operatorManaged).toBe(false);
  });

  it("give a new Agent their image, the Java agent's first", () => {
    const shipped = (image: string, relatedImage?: string) => ({
      ...agent,
      metadata: {
        ...agent.metadata,
        labels: OPERATOR_LABELS,
        annotations:
          relatedImage != null
            ? { "konveyor.io/related-image": relatedImage }
            : undefined,
      },
      spec: { ...agent.spec, image },
    });
    const other = shipped("registry.example/agent-dotnet:v1");
    const java = shipped(
      "registry.example/agent-java:v1",
      "RELATED_IMAGE_AGENT_JAVA"
    );
    expect(toDefaultAgentImage([agent, other, java])).toBe(
      "registry.example/agent-java:v1"
    );
    expect(toDefaultAgentImage([agent, other])).toBe(
      "registry.example/agent-dotnet:v1"
    );
    // a user's Agent never sets the image of the next one
    expect(toDefaultAgentImage([agent])).toBe(DEFAULT_AGENT_IMAGE);
  });
});

describe("Gateway status after an update", () => {
  const observedAt = (observedGeneration: number): Gateway => ({
    ...gateway,
    metadata: { ...gateway.metadata, generation: 3 },
    status: {
      conditions: [
        {
          type: "Ready",
          status: "True",
          reason: "ConnectionVerified",
          lastTransitionTime: "2026-11-02T09:16:00Z",
          observedGeneration,
        },
      ],
    },
  });

  it("is pending while the Ready condition describes an older generation", () => {
    expect(toVerificationStatus(observedAt(2))).toBe("pending");
    expect(toModel(observedAt(2)).lastVerified).toBeUndefined();
    expect(toVerificationStatus(observedAt(3))).toBe("verified");
  });
});

describe("run inputs", () => {
  it("carry the Model, target branch and parameters of a test run", () => {
    expect(
      toAgentRunCreate(
        {
          agentId: "migrate",
          applicationId: 7,
          task: "Go",
          modelId: "claude-sonnet",
          targetBranch: "konveyor/migration-1",
          params: { dry_run: "true" },
        },
        "n"
      ).spec
    ).toEqual({
      agentRef: "migrate",
      instructions: "Go",
      gateway: "claude-sonnet",
      params: [{ name: "dry_run", value: "true" }],
      env: [
        { name: "APP_ID", value: "7" },
        { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
      ],
    });
    expect(
      toAgentRunCreate(
        {
          agentId: "migrate",
          applicationId: 7,
          task: "Go",
          modelId: "",
          targetBranch: "",
        },
        "n"
      ).spec
    ).toEqual({
      agentRef: "migrate",
      instructions: "Go",
      env: [{ name: "APP_ID", value: "7" }],
    });
  });

  it("carry the Model and parameters to a workflow run", () => {
    expect(
      toWorkflowRunCreate({
        planRunId: "r",
        workflowRef: "migrate-app",
        applicationId: 12,
        targetBranch: "b",
        gateway: "claude-sonnet",
        params: { application_name: "x" },
      }).spec
    ).toMatchObject({
      gateway: "claude-sonnet",
      params: [{ name: "application_name", value: "x" }],
    });
  });
});
