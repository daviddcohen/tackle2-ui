/**
 * The adapters against the agentic controller's own objects.
 *
 * Fixtures: `__fixtures__/agentic-controller-d2d229c8/`, verbatim copies of
 * konveyor/agentic-controller `config/defaults/*.yaml` (the content the
 * operator installs) and `config/samples/*.yaml` at `main` @
 * d2d229c87bbad5c8834bdb5b893f096f37eb24a5 (kustomization.yaml and README.md
 * left out). To refresh them, copy both folders again from the controller
 * version you target and update the folder name and this comment.
 *
 * Each object goes domain -> request -> writer over its own spec. An unchanged
 * save may only add empty fields, and the name of a skill as its display name.
 *
 * `__fixtures__/recorded-workflow-runs/` holds AgentWorkflowRuns with the
 * status the controller gave them, as `GET /hub/agentic/workflowruns`
 * answered (tackle2-hub `6c94cb5c`, agentic-controller `cdded34c`). In
 * each, the `HUB_BASE_URL` address and the `example.com/seed` label are
 * placeholders, and `metadata.managedFields` is left out.
 */
import * as fs from "fs";
import * as path from "path";

import * as yaml from "js-yaml";

import type * as Crd from "@app/api/agentic/contract";

import { getCurrentStage, planRunDurationSeconds } from "../projection";
import { failureReasonAtStage, isGitWriteAccessFailure } from "../run-outcome";
import {
  Agent,
  AgentRequest,
  MigrationPlan,
  MigrationPlanRequest,
  ModelProjection,
  ModelRequest,
  Skill,
  SkillCollection,
  SkillCollectionRequest,
  SkillRequest,
} from "../types";

import {
  controllerOwnedSkills,
  toAgent,
  toAgentRunCreate,
  toAgentSpec,
  toAgentTestRun,
  toGatewaySpec,
  toMigrationPlan,
  toModel,
  toPlanRun,
  toSkill,
  toSkillCardSpec,
  toSkillCollection,
  toSkillCollectionSpec,
  toWorkflowRunCreate,
  toWorkflowSpec,
} from "./index";

const FIXTURES = path.join(
  __dirname,
  "__fixtures__",
  "agentic-controller-d2d229c8"
);

interface KubeObject {
  kind: string;
  metadata: Crd.ObjectMeta;
}

const isKubeObject = (value: unknown): value is KubeObject =>
  typeof value === "object" &&
  value !== null &&
  "kind" in value &&
  typeof value.kind === "string" &&
  "metadata" in value;

const loadFolder = (folder: string) =>
  fs
    .readdirSync(path.join(FIXTURES, folder))
    .filter((file) => file.endsWith(".yaml"))
    .sort()
    .flatMap((file) =>
      yaml.loadAll(fs.readFileSync(path.join(FIXTURES, folder, file), "utf8"))
    )
    .filter(isKubeObject);

const defaults = loadFolder("defaults");
const samples = loadFolder("samples");
const objects = [...defaults, ...samples];

interface Kinds {
  Agent: Crd.AgentResource;
  AgentRun: Crd.AgentRun;
  AgentWorkflow: Crd.AgentWorkflow;
  Gateway: Crd.Gateway;
  SkillCard: Crd.SkillCard;
  SkillCollection: Crd.SkillCollection;
}

const ofKind = <K extends keyof Kinds>(kind: K, from = objects) =>
  from.filter((o): o is KubeObject & Kinds[K] => o.kind === kind);

const named = <T extends KubeObject>(list: T[]) =>
  list.map((o) => [o.metadata.name ?? "", o] as const);

// Domain -> request, as the edit forms do on an unchanged save.

const agentRequest = (agent: Agent): AgentRequest => ({
  name: agent.name,
  description: agent.description,
  model: { id: agent.model.id },
  skills: agent.skills.map(({ id }) => ({ id })),
  skillCollections: (agent.skillCollections ?? []).map(({ id }) => ({ id })),
  prompt: agent.prompt,
  capabilities: agent.capabilities,
  parameters: agent.parameters,
});

const planRequest = (plan: MigrationPlan): MigrationPlanRequest => ({
  name: plan.name,
  description: plan.description,
  stages: plan.stages.map((stage) => ({
    id: stage.id,
    name: stage.name,
    agent: { id: stage.agent.id },
    instructions: stage.instructions,
    requiresApproval: stage.requiresApproval,
  })),
});

const skillRequest = (skill: Skill): SkillRequest => ({
  name: skill.name,
  description: skill.description,
  sourceType: skill.sourceType,
  content: skill.content,
  repoUrl: skill.repoUrl,
  repoBranch: skill.repoBranch,
  repoPath: skill.repoPath,
  imageRef: skill.imageRef,
  loadPolicy: skill.loadPolicy,
});

const collectionRequest = (
  collection: SkillCollection
): SkillCollectionRequest => ({
  name: collection.name,
  description: collection.description,
  skills: collection.skills.map(({ id }) => ({ id })),
});

// A sample Gateway names no Provider resource: an edit keeps its provider.
const modelRequest = (model: ModelProjection): ModelRequest => ({
  name: model.name,
  model: model.model,
});

describe("agentic-controller default and sample objects", () => {
  it("loads every fixture", () => {
    expect(ofKind("Agent")).toHaveLength(5);
    expect(ofKind("AgentWorkflow")).toHaveLength(2);
    expect(ofKind("SkillCard")).toHaveLength(6);
    expect(ofKind("SkillCollection")).toHaveLength(1);
    expect(ofKind("Gateway")).toHaveLength(5);
    expect(ofKind("AgentRun")).toHaveLength(1);
  });

  it("marks the operator's defaults, and only them, as operator-managed", () => {
    const managed = (o: KubeObject) => {
      switch (o.kind) {
        case "Agent":
          return ofKind("Agent", [o]).map((a) => toAgent(a).operatorManaged);
        case "AgentWorkflow":
          return ofKind("AgentWorkflow", [o]).map(
            (w) => toMigrationPlan(w).operatorManaged
          );
        case "SkillCard":
          return ofKind("SkillCard", [o]).map(
            (c) => toSkill(c).operatorManaged
          );
        case "SkillCollection":
          return ofKind("SkillCollection", [o]).map(
            (c) => toSkillCollection(c).operatorManaged
          );
        default:
          return [];
      }
    };
    expect(defaults.flatMap(managed)).toEqual(
      Array(defaults.length).fill(true)
    );
    expect(samples.flatMap(managed).every((value) => !value)).toBe(true);
  });

  it("reads the operator's stage and house-rule cards as rules", () => {
    const policies = ofKind("SkillCard").map((card) => [
      card.metadata.name,
      card.spec.type ?? "skill",
      toSkill(card).loadPolicy,
    ]);
    policies.forEach(([, type, loadPolicy]) => expect(loadPolicy).toBe(type));
    expect(policies.some(([, , loadPolicy]) => loadPolicy === "rule")).toBe(
      true
    );
  });

  it.each(named(ofKind("Agent")))("Agent %s round-trips", (_name, agent) => {
    const spec = toAgentSpec(agentRequest(toAgent(agent)), agent.spec);
    expect(spec).toEqual({
      ...agent.spec,
      prompt: agent.spec.prompt ?? "",
      gateways: agent.spec.gateways ?? [],
      skillCards: agent.spec.skillCards ?? [],
      skillCollections: agent.spec.skillCollections ?? [],
      params: agent.spec.params ?? [],
    });
  });

  it.each(named(ofKind("AgentWorkflow")))(
    "AgentWorkflow %s round-trips",
    (_name, workflow) => {
      const spec = toWorkflowSpec(
        planRequest(toMigrationPlan(workflow)),
        workflow.spec
      );
      expect(spec).toEqual(workflow.spec);
    }
  );

  it.each(named(ofKind("SkillCard")))(
    "SkillCard %s round-trips",
    (_name, card) => {
      const spec = toSkillCardSpec(skillRequest(toSkill(card)), card.spec);
      expect(spec).toEqual({
        ...card.spec,
        displayName: card.spec.displayName ?? card.metadata.name,
      });
    }
  );

  it.each(named(ofKind("SkillCollection")))(
    "SkillCollection %s round-trips",
    (_name, collection) => {
      const spec = toSkillCollectionSpec(
        collectionRequest(toSkillCollection(collection)),
        collection.spec,
        controllerOwnedSkills(collection)
      );
      expect(spec).toEqual(collection.spec);
    }
  );

  it.each(named(ofKind("Gateway")))(
    "Gateway %s round-trips",
    (_name, gateway) => {
      const spec = toGatewaySpec(modelRequest(toModel(gateway)), gateway.spec);
      expect(spec).toEqual(gateway.spec);
    }
  );

  it("maps the sample AgentRun as a test run and back", () => {
    const [run] = ofKind("AgentRun");
    const testRun = toAgentTestRun(run);
    expect(testRun).toMatchObject({
      id: "migration-run-001",
      agent: { id: "migration-agent" },
      application: { id: 1, name: "#1" },
      phase: "Pending",
    });
    expect(
      toAgentRunCreate(
        {
          agentId: testRun.agent.id,
          applicationId: testRun.application?.id ?? 0,
          task: testRun.task,
          modelId: run.spec.gateway,
          targetBranch: "konveyor/migration",
        },
        "migration-run-002"
      ).spec
    ).toEqual({
      agentRef: "migration-agent",
      instructions: run.spec.instructions,
      gateway: "gcp-vertex-ai",
      env: [
        { name: "APP_ID", value: "1" },
        { name: "TARGET_BRANCH", value: "konveyor/migration" },
      ],
    });
  });

  it("needs a run-level Model for the shipped workflows: their Agents declare no Gateway", () => {
    const stageAgents = new Set(
      ofKind("AgentWorkflow").flatMap((w) =>
        w.spec.stages.map(({ agentRef }) => agentRef)
      )
    );
    const agents = ofKind("Agent", defaults).filter(
      ({ metadata }) => metadata.name != null && stageAgents.has(metadata.name)
    );
    expect(agents).toHaveLength(stageAgents.size);
    // The controller defaults spec.gateway only for exactly one declared
    // Gateway, so every run of these workflows must name one.
    expect(agents.every(({ spec }) => (spec.gateways ?? []).length === 0)).toBe(
      true
    );
    expect(agents.map((agent) => toAgent(agent).model)).toEqual(
      agents.map(() => ({ id: "", name: "" }))
    );

    const [workflow] = ofKind("AgentWorkflow");
    expect(
      toWorkflowRunCreate({
        workflowRef: workflow.metadata.name ?? "",
        applicationId: 1,
        targetBranch: "konveyor/migration-1",
        gateway: "anthropic-claude",
      }).spec
    ).toEqual({
      workflowRef: workflow.metadata.name,
      gateway: "anthropic-claude",
      env: [
        { name: "APP_ID", value: "1" },
        { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
      ],
    });
  });

  it("reads that the first stage of the attended workflow asks questions", () => {
    const run = toPlanRun(
      toWorkflowRunCreate({
        workflowRef: "java-ee-to-quarkus-attended",
        applicationId: 1,
        targetBranch: "konveyor/quarkus",
      }),
      { workflows: new Map(named(ofKind("AgentWorkflow"))) }
    );
    expect(
      run.stageRuns.filter((s) => s.asksQuestions).map((s) => s.stageId)
    ).toEqual(["interrogate"]);
  });
});

describe("recorded workflow runs", () => {
  const recorded = (file: string) =>
    toPlanRun(
      JSON.parse(
        fs.readFileSync(
          path.join(__dirname, "__fixtures__", "recorded-workflow-runs", file),
          "utf8"
        )
      ) as Crd.AgentWorkflowRun
    );

  it("reads a run whose first stage is starting", () => {
    const run = recorded("running.json");
    expect(run).toMatchObject({
      name: "ui-zls76",
      plan: { id: "java-ee-to-quarkus" },
      application: { id: 1 },
      modelId: "gcp-vertex-ai",
      status: "Running",
      targetBranch: "konveyor/quarkus",
      createdAt: "2026-12-09T12:32:17Z",
      startedAt: "2026-12-09T12:32:20Z",
    });
    expect(
      run.stageRuns.map(({ stageId, status, starting }) => [
        stageId,
        status,
        starting ?? false,
      ])
    ).toEqual([
      ["plan", "Pending", true],
      ["execute", "Pending", false],
      ["verify", "Pending", false],
    ]);
    expect(getCurrentStage(run)).toMatchObject({
      stageRun: { stageId: "plan", agent: { id: "migration-plan-agent" } },
      position: 1,
      total: 3,
    });
    // `Stage "plan" is Pending` is progress, not a reason to show.
    expect(run.waitingReason).toBeUndefined();
    expect(run.heldReason).toBeUndefined();
    expect(run.failureReason).toBeUndefined();
    expect(
      planRunDurationSeconds(run, Date.parse("2026-12-09T12:33:20Z"))
    ).toBe(60);
  });

  it("reads why a run failed at its first stage, and that the rest never ran", () => {
    const run = recorded("failed-clone.json");
    expect(run.status).toBe("Failed");
    expect(run.stageRuns.map(({ status }) => status)).toEqual([
      "Failed",
      "Pending",
      "Pending",
    ]);
    expect(run.stageRuns.some(({ starting }) => starting)).toBe(false);
    expect(getCurrentStage(run)).toMatchObject({
      stageRun: { stageId: "plan" },
      position: 1,
    });
    expect(planRunDurationSeconds(run)).toBe(63);
    expect(failureReasonAtStage(run.failureReason)).toBe(
      "clone: clone https://github.com/konveyor-ecosystem/coolstore: authentication required: Invalid username or token. Password authentication is not supported for Git operations."
    );
    expect(isGitWriteAccessFailure(run.failureReason)).toBe(false);
  });

  it("tells a failure for want of a credential that can push", () => {
    const run = recorded("failed-write-access.json");
    expect(run).toMatchObject({
      application: { id: 4 },
      status: "Failed",
      stageRuns: [{ stageId: "upgrade", status: "Failed" }],
    });
    expect(planRunDurationSeconds(run)).toBe(66);
    expect(failureReasonAtStage(run.failureReason)).toBe(
      "git write access: no write access to https://github.com/spring-projects/spring-petclinic for branch konveyor/spring-boot-3: the application has no source credential (attach a Source Control credential with push access to the application in the Hub)"
    );
    expect(isGitWriteAccessFailure(run.failureReason)).toBe(true);
  });
});
