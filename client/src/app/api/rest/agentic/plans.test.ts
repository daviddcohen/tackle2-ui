import { RenameNotSupportedError } from "@app/agentic";
import type { ProposedWorkflow } from "@app/api/agentic/proposed";
import {
  withCapabilities,
  withoutCapabilities,
} from "@app/test-config/capabilities";

import { hubReply, serveHub, writesOf } from "./__fixtures__/hub-server";
import {
  assignPlanToTargetProfile,
  resolvePlanSkills,
  unassignPlanFromTargetProfile,
} from "./plan-skills";
import {
  createMigrationPlan,
  deleteMigrationPlan,
  getMigrationPlans,
  getPlanAgentUses,
  updateMigrationPlan,
} from "./plans";

const HUB = "/hub/agentic";

const workflow: ProposedWorkflow = {
  metadata: {
    name: "to-quarkus",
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
        skills: { exclude: [{ ref: "legacy-ejb" }] },
      },
    ],
  },
  status: {
    conditions: [{ type: "Ready", status: "True", reason: "AllAgentsReady" }],
  },
};
const agent = {
  metadata: {
    name: "migration-agent",
    annotations: { "konveyor.io/display-name": "Migration agent" },
  },
  spec: { image: "i", prompt: "" },
};
const path = {
  archetype: { id: 2, name: "Java EE" },
  targetProfile: { id: 3, name: "Quarkus" },
  workflow: "to-quarkus",
  applications: [{ id: 1, name: "Inventory" }],
};

const routes = {
  [`GET ${HUB}/workflows`]: [workflow],
  [`GET ${HUB}/workflows/to-quarkus`]: workflow,
  [`GET ${HUB}/workflowruns`]: ["a", "b"].map((name) => ({
    metadata: { name },
    spec: { workflowRef: "to-quarkus" },
  })),
  [`GET ${HUB}/agents`]: [agent],
  [`GET ${HUB}/skills`]: [
    {
      metadata: { name: "legacy-ejb" },
      spec: { displayName: "Legacy EJB", description: "", content: "" },
    },
  ],
  // Go writes an empty list as null, so a path can hold null.
  [`GET ${HUB}/migrationpaths`]: [path, { ...path, applications: null }],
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
  it("lists managed workflows with the names and counts of what they use", async () => {
    const requests = serveHub(routes);
    const [plan] = await getMigrationPlans(String, { runCounts: true });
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
      excludedSkills: [{ id: "legacy-ejb", name: "Legacy EJB" }],
      applicationImpact: {
        matching: 1,
        applications: [{ id: 1, name: "Inventory" }],
      },
    });
    expect(
      requests.find(({ path }) => path === `${HUB}/workflows`)?.query
    ).toBe("?filter=managed:true");
  });

  it("offers models for a stage agent that the Agents list leaves out", async () => {
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/gateways`]: [
        {
          metadata: { name: "claude" },
          spec: { provider: "anthropic", model: "claude" },
          status: { conditions: [{ type: "Ready", status: "True" }] },
        },
      ],
    });
    const [plan] = await getMigrationPlans(String);
    expect(plan.runModels).toMatchObject([{ id: "claude" }]);
    expect(
      requests
        .filter(({ path }) => path === `${HUB}/agents`)
        .map(({ query }) => query)
    ).toEqual([""]);
  });

  it("does not count runs that could not be read as none", async () => {
    serveHub({ ...routes, [`GET ${HUB}/workflowruns`]: hubReply(500) });
    const [plan] = await getMigrationPlans(String, { runCounts: true });
    expect(plan.name).toBe("To Quarkus");
    expect(plan.runCount).toBeUndefined();
  });

  it("finds the Agents of the plans that Konveyor does not manage too", async () => {
    // The Hub deletes an Agent that such a plan still names, so the Delete of
    // an Agent must know of it.
    serveHub({
      [`GET ${HUB}/workflows`]: [
        {
          metadata: { name: "kubectl-plan" },
          spec: {
            stages: [
              { name: "assess", agentRef: "analyzer" },
              { name: "verify", agentRef: "analyzer" },
            ],
          },
        },
      ],
    });
    expect(await getPlanAgentUses()).toEqual([
      {
        id: "kubectl-plan",
        name: "kubectl-plan",
        agentIds: ["analyzer"],
        isListed: false,
      },
    ]);
  });

  it("creates a workflow, with the proposed fields only while they are on", async () => {
    const metadata = {
      name: "to-quarkus",
      annotations: { "konveyor.io/display-name": "To Quarkus" },
    };
    const stage = {
      name: "migrate",
      agentRef: "migration-agent",
      instructions: "Migrate again.",
      execution: { mode: "approve" },
    };
    let requests = serveHub(routes);
    await createMigrationPlan(request);
    expect(requests.find(({ method }) => method === "POST")?.body).toEqual({
      metadata,
      spec: {
        displayName: "To Quarkus",
        description: "Quarkus 3",
        stages: [
          {
            ...stage,
            displayName: "migrate",
            skills: { exclude: [{ ref: "legacy-ejb" }] },
          },
        ],
      },
    });

    withoutCapabilities();
    requests = serveHub(routes);
    await createMigrationPlan(request);
    expect(requests.find(({ method }) => method === "POST")?.body).toEqual({
      metadata,
      spec: { stages: [stage] },
    });
  });

  it("saves only the changed fields over the workflow as it is now", async () => {
    const spec = {
      ...workflow.spec,
      displayName: "Their name",
      stages: [
        ...workflow.spec.stages,
        { name: "validate", agentRef: "migration-agent" },
      ],
    };
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/workflows/to-quarkus`]: { ...workflow, spec },
    });
    await updateMigrationPlan({ id: "to-quarkus", description: "Mine." });
    const put = requests.find(({ method }) => method === "PUT");
    expect(put).toMatchObject({
      path: `${HUB}/workflows/to-quarkus`,
      body: { spec: { ...spec, description: "Mine." } },
    });
    const [, validate] = (put?.body as ProposedWorkflow).spec.stages;
    expect(validate.skills).toBeUndefined();
  });

  it("refuses a rename before any write while names are not editable", async () => {
    withCapabilities({ entityDescriptions: false });
    const requests = serveHub(routes);
    await expect(
      updateMigrationPlan({ id: "to-quarkus", ...request, name: "Renamed" })
    ).rejects.toBeInstanceOf(RenameNotSupportedError);
    expect(writesOf(requests)).toEqual([]);
  });

  it("deletes a plan, and assigns and removes it on a target profile", async () => {
    const requests = serveHub({});
    const ids = { archetypeId: 2, targetProfileId: 3, planId: "to-quarkus" };
    await deleteMigrationPlan("to-quarkus");
    await assignPlanToTargetProfile(ids);
    await unassignPlanFromTargetProfile(ids);
    const profilePlan = "/hub/archetypes/2/targetprofiles/3/workflow";
    expect(
      requests.map(({ method, path, query }) => [method, `${path}${query}`])
    ).toEqual([
      ["DELETE", `${HUB}/workflows/to-quarkus`],
      ["PUT", profilePlan],
      ["DELETE", `${profilePlan}?name=to-quarkus`],
    ]);
    expect(requests[1].body).toEqual({ name: "to-quarkus" });
  });

  it("resolves the skills of a draft", async () => {
    const resolution = { stages: [], everyStage: [] };
    const requests = serveHub({
      [`POST ${HUB}/workflows/skills/resolve`]: resolution,
    });
    const draft = { stages: [{ agent: { id: "migration-agent" } }] };
    await expect(resolvePlanSkills(draft)).resolves.toEqual(resolution);
    expect(requests[0].body).toEqual(draft);
  });
});
