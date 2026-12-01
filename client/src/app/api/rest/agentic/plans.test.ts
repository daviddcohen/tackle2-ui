import { RenameNotSupportedError, agenticErrorReason } from "@app/agentic";
import type { ProposedWorkflow } from "@app/api/agentic/proposed";
import { isNotFoundError } from "@app/queries/retry";
import {
  withCapabilities,
  withoutCapabilities,
} from "@app/test-config/capabilities";

import { hubReply, serveHub, writesOf } from "./__fixtures__/hub-server";
import { assignPlanToTargetProfile, resolvePlanSkills } from "./plan-skills";
import {
  createMigrationPlan,
  deleteMigrationPlan,
  getMigrationPlanById,
  getMigrationPlans,
  getPlanAgentUses,
  updateMigrationPlan,
} from "./plans";

const HUB = "/hub/agentic";

const workflow: ProposedWorkflow = {
  metadata: {
    name: "to-quarkus",
    creationTimestamp: "2026-11-02T09:00:00Z",
    annotations: { "konveyor.io/display-name": "To Quarkus" },
  },
  spec: {
    guide: "One application per run.",
    stages: [
      {
        name: "migrate",
        agentRef: "migration-agent",
        instructions: "Migrate.",
        execution: { mode: "approve", maxTurns: 40 },
      },
    ],
  },
  status: {
    conditions: [{ type: "Ready", status: "True", reason: "AllAgentsReady" }],
  },
};

const batchRun = (name: string, batch: string) => ({
  metadata: { name, labels: { "konveyor.io/planrun": batch } },
  spec: { workflowRef: "to-quarkus" },
});

const routes = {
  [`GET ${HUB}/workflows`]: [workflow],
  [`GET ${HUB}/workflows/to-quarkus`]: workflow,
  [`GET ${HUB}/workflowruns`]: [
    batchRun("a-1", "a"),
    batchRun("a-2", "a"),
    batchRun("b-1", "b"),
  ],
  [`GET ${HUB}/agents`]: [
    {
      metadata: {
        name: "migration-agent",
        annotations: { "konveyor.io/display-name": "Migration agent" },
      },
      spec: { image: "i", prompt: "" },
    },
  ],
  [`GET ${HUB}/skills`]: [],
  [`GET ${HUB}/migrationpaths`]: [
    {
      archetype: { id: 2, name: "Java EE" },
      targetProfile: { id: 3, name: "Quarkus" },
      workflow: "to-quarkus",
      applications: [{ id: 1, name: "Inventory" }],
    },
  ],
};

const request = {
  name: "To Quarkus",
  description: "Quarkus 3",
  stages: [
    {
      id: "migrate",
      name: "migrate",
      agent: { id: "migration-agent" },
      instructions: "Migrate again.",
      requiresApproval: true,
    },
  ],
  excludedSkills: [{ id: "legacy-ejb" }],
};

describe("Plans on the Hub", () => {
  it("lists managed workflows, counting one run per batch", async () => {
    const requests = serveHub(routes);
    const [plan] = await getMigrationPlans({ runCounts: true });
    expect(plan).toMatchObject({
      id: "to-quarkus",
      name: "To Quarkus",
      runCount: 2,
      stages: [
        {
          id: "migrate",
          agent: { id: "migration-agent", name: "Migration agent" },
          requiresApproval: true,
        },
      ],
      readiness: { ready: true },
      applicationImpact: {
        matching: 1,
        applications: [{ id: 1, name: "Inventory" }],
      },
    });
    expect(
      requests.find(({ path }) => path === `${HUB}/workflows`)?.query
    ).toBe("?filter=managed:true");
  });

  it("reads the Agents of every workflow, the unlisted ones too, for an Agent's Delete", async () => {
    // A workflow applied with kubectl has no managed label: the plans list
    // leaves it out, and the Hub deletes an Agent it still names.
    const unlisted = {
      metadata: { name: "kubectl-plan" },
      spec: {
        stages: [
          { name: "assess", agentRef: "analyzer" },
          { name: "migrate", agentRef: "migration-agent" },
          { name: "verify", agentRef: "analyzer" },
        ],
      },
    };
    const listed = {
      ...workflow,
      metadata: {
        ...workflow.metadata,
        labels: { "konveyor.io/managed": "true" },
      },
    };
    const requests = serveHub({
      [`GET ${HUB}/workflows`]: [listed, unlisted],
    });
    expect(await getPlanAgentUses()).toEqual([
      {
        id: "to-quarkus",
        name: "To Quarkus",
        agentIds: ["migration-agent"],
        isListed: true,
      },
      {
        id: "kubectl-plan",
        name: "kubectl-plan",
        agentIds: ["analyzer", "migration-agent"],
        isListed: false,
      },
    ]);
    expect(
      requests.find(({ path }) => path === `${HUB}/workflows`)?.query
    ).toBe("");
  });

  it("names the stage Agent without a Model, with every capability off", async () => {
    withoutCapabilities();
    serveHub(routes);
    const blocker = {
      kind: "noModel",
      agent: { id: "migration-agent", name: "Migration agent" },
    };
    const [plan] = await getMigrationPlans();
    expect(plan.runBlocker).toEqual(blocker);
    expect((await getMigrationPlanById("to-quarkus")).runBlocker).toEqual(
      blocker
    );

    serveHub({
      ...routes,
      [`GET ${HUB}/agents`]: [
        {
          metadata: { name: "migration-agent" },
          spec: { image: "i", prompt: "", gateways: [{ ref: "claude" }] },
        },
      ],
    });
    const [ready] = await getMigrationPlans();
    expect(ready.runBlocker).toBeUndefined();
  });

  it("lists plans without their runs unless asked to count them", async () => {
    const requests = serveHub(routes);
    const [plan] = await getMigrationPlans();
    expect(plan).toMatchObject({ id: "to-quarkus", name: "To Quarkus" });
    expect(plan.runCount).toBeUndefined();
    expect(requests.map(({ path }) => path)).not.toContain(
      `${HUB}/workflowruns`
    );
  });

  it("reads the skills only for the names of excluded skills", async () => {
    let requests = serveHub(routes);
    await getMigrationPlans();
    await getMigrationPlanById("to-quarkus");
    expect(requests.map(({ path }) => path)).not.toContain(`${HUB}/skills`);

    const excluding = {
      ...workflow,
      spec: {
        ...workflow.spec,
        stages: workflow.spec.stages.map((stage) => ({
          ...stage,
          skills: { exclude: [{ ref: "legacy-ejb" }] },
        })),
      },
    };
    requests = serveHub({
      ...routes,
      [`GET ${HUB}/workflows`]: [excluding],
      [`GET ${HUB}/workflows/to-quarkus`]: excluding,
      [`GET ${HUB}/skills`]: [
        {
          metadata: { name: "legacy-ejb" },
          spec: { displayName: "Legacy EJB", description: "", content: "" },
        },
      ],
    });
    const [listed] = await getMigrationPlans();
    expect(listed.excludedSkills).toEqual([
      { id: "legacy-ejb", name: "Legacy EJB" },
    ]);
    const one = await getMigrationPlanById("to-quarkus");
    expect(one.excludedSkills).toEqual([
      { id: "legacy-ejb", name: "Legacy EJB" },
    ]);
    expect(
      requests.filter(({ path }) => path === `${HUB}/skills`)
    ).toHaveLength(2);
  });

  it("reads one plan without its runs", async () => {
    const requests = serveHub(routes);
    const plan = await getMigrationPlanById("to-quarkus");
    expect(plan).toMatchObject({ id: "to-quarkus", name: "To Quarkus" });
    // Its run count comes from its runs, read apart (useFetchMigrationPlanById).
    expect(plan.runCount).toBeUndefined();
    expect(requests.map(({ path }) => path)).not.toContain(
      `${HUB}/workflowruns`
    );
  });

  it("reads the migration paths only while target profile plans are on", async () => {
    withCapabilities({ targetProfilePlans: false });
    const requests = serveHub(routes);
    const plan = await getMigrationPlanById("to-quarkus");
    expect(plan.applicationImpact).toBeUndefined();
    expect(requests.map(({ path }) => path)).not.toContain(
      `${HUB}/migrationpaths`
    );
  });

  it("still lists plans when the runs cannot be read", async () => {
    serveHub({
      ...routes,
      [`GET ${HUB}/workflowruns`]: hubReply(500, { error: "down" }),
    });
    const [plan] = await getMigrationPlans({ runCounts: true });
    expect(plan.runCount).toBeUndefined();
  });

  it("creates a workflow with the proposed fields only while they are on", async () => {
    let requests = serveHub(routes);
    await createMigrationPlan(request);
    expect(requests.find(({ method }) => method === "POST")?.body).toEqual({
      metadata: {
        name: "to-quarkus",
        annotations: { "konveyor.io/display-name": "To Quarkus" },
      },
      spec: {
        displayName: "To Quarkus",
        description: "Quarkus 3",
        stages: [
          {
            name: "migrate",
            displayName: "migrate",
            agentRef: "migration-agent",
            instructions: "Migrate again.",
            execution: { mode: "approve" },
            skills: { exclude: [{ ref: "legacy-ejb" }] },
          },
        ],
      },
    });

    withCapabilities({ entityDescriptions: false, skillExclusions: false });
    requests = serveHub(routes);
    await createMigrationPlan(request);
    expect(requests.find(({ method }) => method === "POST")?.body).toEqual({
      metadata: {
        name: "to-quarkus",
        annotations: { "konveyor.io/display-name": "To Quarkus" },
      },
      spec: {
        stages: [
          {
            name: "migrate",
            agentRef: "migration-agent",
            instructions: "Migrate again.",
            execution: { mode: "approve" },
          },
        ],
      },
    });
  });

  it("replaces the spec over the current one and keeps its own fields", async () => {
    const requests = serveHub(routes);
    await updateMigrationPlan({ id: "to-quarkus", ...request });
    expect(writesOf(requests)).toEqual([`PUT ${HUB}/workflows/to-quarkus`]);
    const put = requests.find(({ method }) => method === "PUT");
    expect(put?.body).toMatchObject({
      metadata: { name: "to-quarkus" },
      spec: {
        guide: "One application per run.",
        stages: [
          {
            name: "migrate",
            instructions: "Migrate again.",
            execution: { mode: "approve", maxTurns: 40 },
          },
        ],
      },
    });
  });

  it("refuses a rename before any write while names are not editable", async () => {
    withCapabilities({ entityDescriptions: false });
    const requests = serveHub(routes);
    await expect(
      updateMigrationPlan({ id: "to-quarkus", ...request, name: "Renamed" })
    ).rejects.toBeInstanceOf(RenameNotSupportedError);
    expect(writesOf(requests)).toEqual([]);
  });

  it("deletes the workflow", async () => {
    const requests = serveHub(routes);
    await deleteMigrationPlan("to-quarkus");
    expect(writesOf(requests)).toEqual([`DELETE ${HUB}/workflows/to-quarkus`]);
  });

  it("sends no resolve while the server does not resolve skills", async () => {
    withCapabilities({ planSkillResolve: false });
    const requests = serveHub({
      [`POST ${HUB}/workflows/skills/resolve`]: { stages: [], everyStage: [] },
    });
    const draft = { stages: [{ agent: { id: "migration-agent" } }] };
    const refusal = await resolvePlanSkills(draft).catch((error) => error);
    expect(isNotFoundError(refusal)).toBe(true);
    expect(agenticErrorReason(refusal)).toBe("NotFound");
    expect(requests).toEqual([]);
  });

  it("resolves a draft's skills and assigns a plan to a target profile", async () => {
    const resolution = { stages: [], everyStage: [] };
    const requests = serveHub({
      [`POST ${HUB}/workflows/skills/resolve`]: resolution,
    });
    const draft = { stages: [{ agent: { id: "migration-agent" } }] };
    await expect(resolvePlanSkills(draft)).resolves.toEqual(resolution);
    await assignPlanToTargetProfile({
      archetypeId: 2,
      targetProfileId: 3,
      planId: "to-quarkus",
    });
    expect(
      requests.map(({ method, path, body }) => [method, path, body])
    ).toEqual([
      ["POST", `${HUB}/workflows/skills/resolve`, draft],
      [
        "PUT",
        "/hub/archetypes/2/targetprofiles/3/workflow",
        { name: "to-quarkus" },
      ],
    ]);
  });
});
