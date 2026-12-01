import type {
  AgentResource,
  AgentRun,
  AgentWorkflow,
  AgentWorkflowRun,
  Condition,
  SkillCard,
} from "@app/api/agentic/contract";

import {
  toAgent,
  toAgentTestRun,
  toMigrationPlan,
  toPlanRun,
  toSkill,
} from "./index";

// Conditions as the controller sets them (agentic-controller
// internal/controller: skillcard, agent, agentworkflow, agentrun and
// agentworkflowrun reconcilers).

const ready = (
  status: Condition["status"],
  reason: string,
  message = "",
  observedGeneration?: number
): Condition => ({
  type: "Ready",
  status,
  reason,
  message,
  ...(observedGeneration != null ? { observedGeneration } : {}),
});

const inlineCard = (
  conditions: Condition[],
  generation?: number
): SkillCard => ({
  metadata: {
    name: "custom-skill",
    ...(generation != null ? { generation } : {}),
  },
  spec: { inline: "# Steps" },
  status: { conditions },
});

const imageCard = (conditions: Condition[]): SkillCard => ({
  metadata: { name: "image-skill" },
  spec: { image: "quay.io/konveyor/skills:no-such-tag" },
  status: { conditions },
});

const agent = (conditions: Condition[]): AgentResource => ({
  metadata: { name: "migrator" },
  spec: {
    image: "quay.io/konveyor/agent:latest",
    gateways: [{ ref: "claude" }],
  },
  status: { conditions },
});

const workflow = (conditions: Condition[]): AgentWorkflow => ({
  metadata: { name: "to-quarkus" },
  spec: { stages: [{ name: "first", agentRef: "migrator" }] },
  status: { conditions },
});

describe("Ready conditions", () => {
  const invalidContent =
    "inline content is not a valid skill: no YAML frontmatter: file does not start with ---";

  it("reads a skill the controller rejects as not ready, with its message", () => {
    expect(
      toSkill(
        inlineCard([ready("False", "InvalidSkillContent", invalidContent)])
      ).readiness
    ).toEqual({ ready: false, message: invalidContent });
    expect(
      toSkill(inlineCard([ready("True", "InlineContentReady")])).readiness
    ).toEqual({ ready: true });
  });

  it("says nothing before the controller reports on the current spec", () => {
    expect(toSkill(inlineCard([])).readiness).toBeUndefined();
    expect(
      toSkill(inlineCard([ready("Unknown", "Reconciling")])).readiness
    ).toBeUndefined();
    // Just edited: the condition still describes generation 1.
    expect(
      toSkill(
        inlineCard(
          [ready("False", "InvalidSkillContent", invalidContent, 1)],
          2
        )
      ).readiness
    ).toBeUndefined();
    expect(
      toSkill(
        inlineCard(
          [ready("False", "InvalidSkillContent", invalidContent, 2)],
          2
        )
      ).readiness
    ).toEqual({ ready: false, message: invalidContent });
    // A condition without its own generation is read at the status's.
    const card = inlineCard(
      [ready("False", "InvalidSkillContent", invalidContent)],
      2
    );
    const stale = {
      ...card,
      status: { ...card.status, observedGeneration: 1 },
    };
    expect(toSkill(stale).readiness).toBeUndefined();
    expect(toSkill(stale).readinessPending).toBe("custom-skill@2");
    const current = {
      ...card,
      status: { ...card.status, observedGeneration: 2 },
    };
    expect(toSkill(current).readiness).toEqual({
      ready: false,
      message: invalidContent,
    });
    expect(toSkill(current).readinessPending).toBeUndefined();
  });

  it("marks a spec the controller has not reported on yet, so it is read again", () => {
    // Just created: no condition yet.
    expect(toSkill(inlineCard([], 1)).readinessPending).toBe("custom-skill@1");
    // Just edited: the condition still describes generation 1.
    expect(
      toSkill(inlineCard([ready("True", "InlineContentReady", "", 1)], 2))
        .readinessPending
    ).toBe("custom-skill@2");
    expect(
      toAgent({
        ...agent([ready("True", "Ready", "", 3)]),
        metadata: { name: "migrator", uid: "a1b2", generation: 4 },
      }).readinessPending
    ).toBe("a1b2@4");
    expect(
      toMigrationPlan({
        ...workflow([]),
        metadata: { name: "to-quarkus", generation: 1 },
      }).readinessPending
    ).toBe("to-quarkus@1");
    // Reported for the current spec, or no generation to compare (the
    // development mock serves none).
    expect(
      toSkill(inlineCard([ready("True", "InlineContentReady", "", 2)], 2))
        .readinessPending
    ).toBeUndefined();
    expect(toSkill(inlineCard([])).readinessPending).toBeUndefined();
  });

  it("reads an image skill whose image cannot be found as not ready", () => {
    const missing = "image quay.io/konveyor/skills:no-such-tag not found";
    expect(
      toSkill(
        imageCard([
          ready("True", "ImageReferenceSet"),
          {
            type: "Resolvable",
            status: "False",
            reason: "ArtifactMissing",
            message: missing,
          },
        ])
      ).readiness
    ).toEqual({ ready: false, message: missing });
    // The registry could not be checked: the pod may still pull it.
    expect(
      toSkill(
        imageCard([
          ready("True", "ImageReferenceSet"),
          {
            type: "Resolvable",
            status: "Unknown",
            reason: "ResolveInconclusive",
            message: "registry unreachable",
          },
        ])
      ).readiness
    ).toEqual({ ready: true });
  });

  it("reads an agent whose skill or model is not ready as not ready", () => {
    const message = 'SkillCard "custom-skill" is not Ready';
    expect(
      toAgent(agent([ready("False", "DependenciesNotReady", message)]))
        .readiness
    ).toEqual({ ready: false, message });
    expect(
      toAgent(agent([ready("True", "AllDependenciesReady")])).readiness
    ).toEqual({ ready: true });
    expect(toAgent(agent([])).readiness).toBeUndefined();
  });

  it("holds a run of a plan that is not ready, after a stage agent without a model", () => {
    const message = 'stage "first": Agent "migrator" is not Ready';
    const notReady = workflow([ready("False", "AgentsNotReady", message)]);
    const agents = new Map([["migrator", agent([])]]);
    expect(toMigrationPlan(notReady, { agents })).toMatchObject({
      readiness: { ready: false, message },
      runBlocker: { kind: "notReady", message },
    });
    // The Agents could not be read: the plan's own condition still holds it.
    expect(toMigrationPlan(notReady).runBlocker).toEqual({
      kind: "notReady",
      message,
    });
    const withoutModel = agent([]);
    withoutModel.spec.gateways = [];
    const noModel = new Map([["migrator", withoutModel]]);
    expect(toMigrationPlan(notReady, { agents: noModel }).runBlocker).toEqual({
      kind: "noModel",
      agent: { id: "migrator", name: "migrator" },
    });
    expect(
      toMigrationPlan(workflow([ready("True", "AllAgentsReady")]), { agents })
        .runBlocker
    ).toBeUndefined();
  });
});

describe("Why a run waits", () => {
  const testRun = (status: AgentRun["status"]): AgentRun => ({
    metadata: {
      name: "migrator-test-1",
      creationTimestamp: "2026-11-30T10:00:00Z",
    },
    spec: { agentRef: "migrator" },
    status,
  });

  it("gives the reason a test run of a not ready agent has not started", () => {
    const message = 'Agent "migrator" is not Ready';
    const notReady: Condition = {
      type: "Succeeded",
      status: "Unknown",
      reason: "AgentNotReady",
      message,
    };
    // The CRD defaults the phase to Pending.
    expect(
      toAgentTestRun(testRun({ phase: "Pending", conditions: [notReady] }))
    ).toMatchObject({ phase: "Pending", waitingReason: message });
    expect(
      toAgentTestRun(testRun({ conditions: [notReady] })).waitingReason
    ).toBe(message);
  });

  it("gives the reason the sandbox pod of a test run does not run yet", () => {
    const message =
      'Waiting for sandbox pod "migrator-test-1" to run (unschedulable: 0/1 nodes are available: 1 node(s) were unschedulable.)';
    expect(
      toAgentTestRun(
        testRun({
          phase: "Pending",
          sandboxName: "migrator-test-1",
          conditions: [
            {
              type: "Succeeded",
              status: "Unknown",
              reason: "PodNotRunning",
              message,
            },
          ],
        })
      ).waitingReason
    ).toBe(message);
  });

  it("says nothing once the run has started, or when nothing explains the wait", () => {
    // A Sandbox just created: on its way.
    expect(
      toAgentTestRun(
        testRun({
          phase: "Pending",
          sandboxName: "migrator-test-1",
          conditions: [
            {
              type: "Succeeded",
              status: "Unknown",
              reason: "SandboxCreated",
              message: 'Sandbox "migrator-test-1" created',
            },
          ],
        })
      ).waitingReason
    ).toBeUndefined();
    expect(
      toAgentTestRun(
        testRun({
          phase: "Running",
          startTime: "2026-11-30T10:01:00Z",
          conditions: [
            {
              type: "Succeeded",
              status: "Unknown",
              reason: "Running",
              message: "",
            },
          ],
        })
      ).waitingReason
    ).toBeUndefined();
    expect(toAgentTestRun(testRun(undefined)).waitingReason).toBeUndefined();
  });

  it("gives the reason a plan run of a not ready plan has not started", () => {
    const message = 'AgentWorkflow "to-quarkus" is not Ready';
    const waiting = (name: string, app: string): AgentWorkflowRun => ({
      metadata: {
        name,
        creationTimestamp: "2026-11-30T10:00:00Z",
        labels: {
          "konveyor.io/application": app,
          "konveyor.io/planrun": "batch-1",
        },
      },
      spec: { workflowRef: "to-quarkus" },
      status: {
        phase: "Pending",
        conditions: [ready("False", "WorkflowNotReady", message)],
      },
    });
    const planRun = toPlanRun([waiting("a", "1"), waiting("b", "2")]);
    expect(planRun.status).toBe("Pending");
    expect(planRun.waitingReason).toBe(message);

    // Started: the plan is Ready, its stages are being set up.
    const starting: AgentWorkflowRun = {
      ...waiting("a", "1"),
      status: { phase: "Pending", startTime: "2026-11-30T10:01:00Z" },
    };
    expect(toPlanRun([starting]).waitingReason).toBeUndefined();
    const started: AgentWorkflowRun = {
      ...waiting("a", "1"),
      status: { phase: "Running", startTime: "2026-11-30T10:01:00Z" },
    };
    expect(toPlanRun([started]).waitingReason).toBeUndefined();
  });
});
