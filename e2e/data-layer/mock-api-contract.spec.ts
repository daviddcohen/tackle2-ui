/**
 * The MSW agentic mock behaves like the backend the UI talks to. The
 * configuration plane answers as the Hub's agentic resources do (strict
 * decoding with 400, 404 on unknown names, 204 on PUT and DELETE, only the
 * spec copied on PUT, Kubernetes errors as 500 `{ error }`); the prototype
 * routes of the execution plane answer as a REST backend (400, 404, 409,
 * 202). Mock server: client/src/mocks/stub-new-work/agentic/.
 */
import type { Page } from "@playwright/test";

import {
  type HubResource,
  type Named,
  agenticGet,
  agenticRequest,
  bootMockApi,
  expect,
  fixtureGraph,
  hubAgenticGet,
  hubAgenticRequest,
  hubRequest,
  test,
} from "../support";

interface Ref {
  id: string;
}
interface Stage extends Named {
  agent: Ref;
  instructions: string;
  requiresApproval: boolean;
}
interface Plan extends Named {
  stages: Stage[];
  runCount?: number;
  migrationPaths?: {
    archetype: { id: number };
    targetProfile: { id: number };
  }[];
}
interface PlanRun extends Named {
  planId: string;
  status: string;
  targetBranch: string;
  stageRuns: { stageId: string; status: string }[];
  applications: { id: number; name: string }[];
}

const list = <T>(page: Page, path: string) => agenticGet<T[]>(page, path);
const resources = <Spec = Record<string, unknown>>(page: Page, path: string) =>
  hubAgenticGet<HubResource<Spec>[]>(page, path);

/** The configuration resource collections, with the proposed providers. */
const CONFIG_PATHS = [
  "/skills",
  "/skillcollections",
  "/gateways",
  "/providers",
  "/agents",
];

test("400: bodies the strict decoder refuses, and empty plans, store nothing", async ({
  page,
}) => {
  await bootMockApi(page);
  for (const path of CONFIG_PATHS) {
    const before = (await resources(page, path)).length;
    const response = await hubAgenticRequest<{ error: unknown }>(
      page,
      "POST",
      path,
      { metadata: { name: "refused" }, spec: { colour: "red" } }
    );
    expect(response.status, path).toBe(400);
    expect(response.body.error, path).toBe('json: unknown field "colour"');
    expect((await resources(page, path)).length, path).toBe(before);
  }
  const plans = (await list(page, "/plans")).length;
  const empty = await agenticRequest<{ message: unknown }>(
    page,
    "POST",
    "/plans",
    {}
  );
  expect(empty.status).toBe(400);
  expect(typeof empty.body.message).toBe("string");
  expect((await list(page, "/plans")).length).toBe(plans);
});

test("500: a taken resource name is AlreadyExists", async ({ page }) => {
  await bootMockApi(page);
  const [source] = await resources(page, "/agents");
  const duplicate = await hubAgenticRequest<{ error: string }>(
    page,
    "POST",
    "/agents",
    { metadata: { name: source.metadata.name }, spec: source.spec }
  );
  expect(duplicate.status).toBe(500);
  expect(duplicate.body.error).toBe(
    `agents.konveyor.io "${source.metadata.name}" already exists`
  );
  const after = await resources(page, "/agents");
  expect(
    after.filter(({ metadata }) => metadata.name === source.metadata.name)
  ).toHaveLength(1);
});

test("PUT uses the URL name, copies only the spec and returns 204", async ({
  page,
}) => {
  await bootMockApi(page);
  const [a, b] = await resources<{ displayName?: string }>(page, "/skills");
  const response = await hubAgenticRequest(
    page,
    "PUT",
    `/skills/${a.metadata.name}`,
    {
      metadata: { name: b.metadata.name },
      spec: { ...a.spec, displayName: "X renamed" },
    }
  );
  expect(response.status).toBe(204);
  expect(response.body).toBeNull();
  const after = await resources<{ displayName?: string }>(page, "/skills");
  expect(
    after.find(({ metadata }) => metadata.name === a.metadata.name)?.spec
      .displayName
  ).toBe("X renamed");
  expect(
    after.find(({ metadata }) => metadata.name === b.metadata.name)?.spec
      .displayName
  ).toBe(b.spec.displayName);
});

test("PUT /agents/:name with the Agent's own spec returns 204 No Content", async ({
  page,
}) => {
  await bootMockApi(page);
  const [agent] = await resources(page, "/agents");
  const response = await hubAgenticRequest(
    page,
    "PUT",
    `/agents/${agent.metadata.name}`,
    {
      metadata: agent.metadata,
      spec: agent.spec,
    }
  );
  expect(response.status).toBe(204);
  expect(response.body).toBeNull();
});

// The Hub has no in-use protection: Kubernetes deletes a referenced object
// and the references stay. The pages' usage checks are what guard a delete.
test("204: a referenced Agent or Model is deleted, and its references stay", async ({
  page,
}) => {
  await bootMockApi(page);
  const [plan] = await list<Plan>(page, "/plans");
  const usedAgent = plan.stages[0].agent.id;
  expect(
    (await hubAgenticRequest(page, "DELETE", `/agents/${usedAgent}`)).status
  ).toBe(204);
  expect(
    (await hubAgenticRequest(page, "GET", `/agents/${usedAgent}`)).status
  ).toBe(404);
  const [after] = await list<Plan>(page, "/plans");
  expect(after.stages[0].agent.id).toBe(usedAgent);

  const agents = await resources<{ gateways?: { ref: string }[] }>(
    page,
    "/agents"
  );
  const gateways = await resources(page, "/gateways");
  const defaultGateway = await hubRequest<string>(
    page,
    "GET",
    "/settings/agentic.gateway.default"
  );
  const usesGateway = (name: string) =>
    agents.some(({ spec }) => spec.gateways?.[0]?.ref === name);
  const usedGateway = gateways.find(
    ({ metadata }) =>
      metadata.name !== defaultGateway.body && usesGateway(metadata.name)
  );
  expect(usedGateway).toBeDefined();
  expect(
    (
      await hubAgenticRequest(
        page,
        "DELETE",
        `/gateways/${usedGateway!.metadata.name}`
      )
    ).status
  ).toBe(204);
  const agentsAfter = await resources<{ gateways?: { ref: string }[] }>(
    page,
    "/agents"
  );
  expect(
    agentsAfter.some(
      ({ spec }) => spec.gateways?.[0]?.ref === usedGateway!.metadata.name
    )
  ).toBe(true);

  // The default Gateway too; the setting then reads as unset.
  expect(
    (
      await hubAgenticRequest(
        page,
        "DELETE",
        `/gateways/${defaultGateway.body}`
      )
    ).status
  ).toBe(204);
  expect(
    (await hubRequest<string>(page, "GET", "/settings/agentic.gateway.default"))
      .body
  ).toBe("");
});

test("names are opaque strings; unknown names are 404, and deleting one is 204", async ({
  page,
}) => {
  await bootMockApi(page);
  const [skill] = await resources(page, "/skills");
  expect(typeof skill.metadata.name).toBe("string");
  expect((await hubAgenticRequest(page, "GET", "/skills/abc")).status).toBe(
    404
  );
  expect((await hubAgenticRequest(page, "DELETE", "/skills/abc")).status).toBe(
    204
  );
  for (const path of ["/plans/NaN", "/plans/0"])
    expect((await agenticRequest(page, "GET", path)).status, path).toBe(404);
});

interface MigrationView {
  preflight?: string;
  targetProfile?: { id: number };
  plan?: { id: string };
  migrationPaths?: {
    targetProfile: { id: number; name: string };
    plan?: { id: string; name: string };
  }[];
}

/** The views of every application of the fixture graph, by id. */
const migrationViews = async (page: Page) => {
  const { applications } = await fixtureGraph(page);
  return agenticGet<Record<number, MigrationView>>(
    page,
    `/application-migrations?applicationIds=${applications.map(({ id }) => id).join(",")}`
  );
};

test("202: starting migrations returns the created plan runs", async ({
  page,
}) => {
  await bootMockApi(page);
  // An application with a default path: exactly one of its target profiles
  // has a migration plan.
  const views = await migrationViews(page);
  const id = Object.keys(views)
    .map(Number)
    .find((candidate) => views[candidate].targetProfile != null);
  expect(id, "an application with a default target profile").toBeDefined();
  const response = await agenticRequest<{ planRuns: Named[] }>(
    page,
    "POST",
    "/application-migrations",
    { applicationIds: [id], planSelection: "recommended", targetBranch: "x" }
  );
  expect(response.status).toBe(202);
  expect(response.body.planRuns).toHaveLength(1);
  const run = await agenticGet<PlanRun>(
    page,
    `/plan-runs/${response.body.planRuns[0].id}`
  );
  expect(run.targetBranch).toBe("x");
  expect(run.planId).toBe(views[id!].plan?.id);
});

test("409 without a pick, 202 with one: an application with several runnable target profiles", async ({
  page,
}) => {
  await bootMockApi(page);
  const views = await migrationViews(page);
  // Ready applications whose target profiles run two plans ...
  const candidates = Object.keys(views)
    .map(Number)
    .filter(
      (id) =>
        views[id].preflight === "ready" &&
        (views[id].migrationPaths ?? []).filter(({ plan }) => plan != null)
          .length > 1
    );
  // ... on the same target profiles (one archetype).
  const profilesOf = (id: number) =>
    (views[id].migrationPaths ?? [])
      .map(({ targetProfile }) => targetProfile.id)
      .join();
  const ids = candidates.filter(
    (id) => profilesOf(id) === profilesOf(candidates[0])
  );
  expect(ids.length, "two such applications").toBeGreaterThan(1);
  // No default path: the server does not guess.
  for (const id of ids) expect(views[id].targetProfile).toBeUndefined();
  const start = (id: number, body: object = {}) =>
    agenticRequest<{ planRuns: Named[] }>(
      page,
      "POST",
      "/application-migrations",
      {
        applicationIds: [id],
        planSelection: "recommended",
        targetBranch: "main",
        ...body,
      }
    );
  const unpicked = await start(ids[0]);
  expect(unpicked.status).toBe(409);
  expect(JSON.stringify(unpicked.body)).toContain(
    "Pick the target profile it runs on."
  );

  // The pick decides the plan: each runnable profile runs its own plan (one
  // application per start, since a started application is no longer ready).
  const paths = views[ids[0]].migrationPaths!.filter(
    (path) => path.plan != null
  );
  for (const [index, { targetProfile, plan }] of paths.entries()) {
    const id = ids[index];
    const picked = await start(id, {
      targetProfiles: [
        { application: { id }, targetProfile: { id: targetProfile.id } },
      ],
    });
    expect(picked.status, targetProfile.name).toBe(202);
    const run = await agenticGet<PlanRun>(
      page,
      `/plan-runs/${picked.body.planRuns[0].id}`
    );
    expect(run.planId, targetProfile.name).toBe(plan!.id);
  }
});

test("400: starting migrations without applications or without a Plan", async ({
  page,
}) => {
  await bootMockApi(page);
  const empty = await agenticRequest(page, "POST", "/application-migrations", {
    applicationIds: [],
    planSelection: "single",
    targetBranch: "",
  });
  expect(empty.status).toBe(400);
  const noPlan = await agenticRequest(page, "POST", "/application-migrations", {
    applicationIds: [1],
    planSelection: "single",
    targetBranch: "main",
  });
  expect(noPlan.status).toBe(400);
});

test("409: approving a stage that is not awaiting approval", async ({
  page,
}) => {
  await bootMockApi(page);
  const runs = await list<PlanRun>(page, "/plan-runs");
  const done = runs.find((run) => run.status === "Succeeded");
  expect(done).toBeDefined();
  const response = await agenticRequest(
    page,
    "POST",
    `/plan-runs/${done!.id}/stages/${done!.stageRuns[0].stageId}/approve`
  );
  expect(response.status).toBe(409);
  const after = await agenticGet<PlanRun>(page, `/plan-runs/${done!.id}`);
  expect(after.stageRuns[0].status).toBe("Succeeded");
});

test("201: a created plan gets server-computed fields and resolves its skills", async ({
  page,
}) => {
  await bootMockApi(page);
  const [source] = await list<Plan>(page, "/plans");
  const created = await agenticRequest<Named>(page, "POST", "/plans", {
    name: "copy",
    description: "",
    stages: source.stages.map((stage) => ({
      name: stage.name,
      agent: { id: stage.agent.id },
      instructions: stage.instructions,
      requiresApproval: stage.requiresApproval,
    })),
    // Server-derived: client values are ignored. A plan's paths come from
    // the target profiles that reference it.
    migrationPaths: source.migrationPaths,
    runCount: 7,
  });
  expect(created.status).toBe(201);
  const plan = await agenticGet<Plan>(page, `/plans/${created.body.id}`);
  expect(plan.runCount).toBe(0);
  expect(plan.migrationPaths ?? []).toEqual([]);
  const sourcePaths = source.migrationPaths ?? [];
  expect(sourcePaths.length, "a plan a target profile uses").toBeGreaterThan(0);
  const resolved = await agenticRequest<{
    stages: { skills: unknown[] }[];
    everyStage: { skills: unknown[] }[];
  }>(page, "POST", "/plans/skills/resolve", {
    stages: plan.stages.map((stage) => ({
      agent: { id: stage.agent.id },
      name: stage.name,
    })),
    // Preview the new plan on the source plan's target profiles.
    targetProfiles: sourcePaths.map(({ targetProfile }) => ({
      id: targetProfile.id,
    })),
  });
  expect(resolved.status).toBe(200);
  expect(resolved.body.stages).toHaveLength(plan.stages.length);
  expect(
    [...resolved.body.stages, ...resolved.body.everyStage].flatMap(
      (group) => group.skills
    ).length
  ).toBeGreaterThan(0);
});

test("503: the apiError scenario fails every agentic endpoint alike", async ({
  page,
}) => {
  await bootMockApi(page, { apiError: true });
  for (const path of [
    ...CONFIG_PATHS,
    "/skillcollections/1",
    "/skillattachments",
    "/skills/1/workflows",
  ])
    expect((await hubAgenticRequest(page, "GET", path)).status, path).toBe(503);
  for (const path of [
    "/plans",
    "/plan-runs",
    "/agent-runs",
    "/plan-runs/1/agent-runs",
    "/agent-runs/run-1-migrate/logs?container=agent",
  ])
    expect((await agenticRequest(page, "GET", path)).status, path).toBe(503);
});

test("run observability: agent runs, resource, transcript and logs by offset", async ({
  page,
}) => {
  await bootMockApi(page);
  const run = await agenticGet<PlanRun>(page, "/plan-runs/1");
  const agentRuns = await list<{
    name: string;
    stageId: string;
    phase: string;
    containers: string[];
  }>(page, "/plan-runs/1/agent-runs");
  // One agent run per started stage per application, stage by stage.
  const started = run.stageRuns
    .filter((stage) => stage.status !== "Pending")
    .map((stage) => stage.stageId);
  expect([...new Set(agentRuns.map((agentRun) => agentRun.stageId))]).toEqual(
    started
  );
  started.forEach((stageId) =>
    expect(
      agentRuns.filter((agentRun) => agentRun.stageId === stageId),
      stageId
    ).toHaveLength(Math.max(run.applications.length, 1))
  );
  const [first] = agentRuns;
  expect(first.containers).toEqual(["skill-loader", "agent"]);
  const resource = await agenticGet<{
    kind: string;
    metadata: { name: string };
    status: { phase: string };
  }>(page, `/agent-runs/${first.name}`);
  expect(resource.kind).toBe("AgentRun");
  expect(resource.metadata.name).toBe(first.name);
  // The recorded transcript: NDJSON lines from a line offset, the recording
  // status in a header, as the hub serves it.
  const transcript = await page.evaluate(async (url) => {
    const response = await fetch(url);
    return {
      httpStatus: response.status,
      status: response.headers.get("X-Transcript-Status"),
      body: await response.text(),
    };
  }, `/hub/prototype/agentic/agent-runs/${first.name}/transcript?offset=0`);
  expect(transcript.httpStatus).toBe(200);
  expect(["complete", "incomplete", "skipped"]).toContain(transcript.status);
  expect(transcript.body === "" || transcript.body.endsWith("\n")).toBe(true);
  const chunk = await agenticGet<{
    text: string;
    offset: number;
    nextOffset: number;
    complete: boolean;
  }>(page, `/agent-runs/${first.name}/logs?container=skill-loader&offset=0`);
  expect(chunk.text.length).toBeGreaterThan(0);
  // Offsets count UTF-8 bytes, like the hub's text/plain body.
  expect(chunk.nextOffset).toBe(Buffer.byteLength(chunk.text, "utf8"));
  const rest = await agenticGet<{ text: string }>(
    page,
    `/agent-runs/${first.name}/logs?container=skill-loader&offset=${chunk.nextOffset}`
  );
  expect(rest.text).toBe("");
  // Past the end: no text, not an error (the hub seeks to the end).
  const pastEnd = await agenticGet<{ text: string; nextOffset: number }>(
    page,
    `/agent-runs/${first.name}/logs?container=skill-loader&offset=${chunk.nextOffset + 100}`
  );
  expect(pastEnd).toMatchObject({
    text: "",
    nextOffset: chunk.nextOffset + 100,
  });
  for (const path of [
    "/plan-runs/9999/agent-runs",
    "/agent-runs/no-such-run",
    `/agent-runs/${first.name}/logs?container=sidecar`,
  ])
    expect((await agenticRequest(page, "GET", path)).status, path).toBe(404);
  expect(
    (
      await agenticRequest(
        page,
        "GET",
        `/agent-runs/${first.name}/logs?container=agent&offset=-1`
      )
    ).status
  ).toBe(400);
});
