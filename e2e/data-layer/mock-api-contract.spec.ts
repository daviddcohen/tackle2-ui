/**
 * The MSW agentic mock behaves like the backend the UI talks to: every
 * agentic route answers as the Hub's agentic resources do (strict decoding
 * with 400, 404 on unknown names, 201 on POST, 204 on PUT and DELETE, only
 * the spec copied on PUT, Kubernetes errors as 500 `{ error }`), and the
 * proposed routes (`PROPOSED_AGENTIC_PATHS` in
 * client/src/app/api/rest/agentic/paths.ts) answer with the bodies their
 * JSDoc states. Mock server: client/src/mocks/stub-new-work/agentic/.
 */
import type { Page } from "@playwright/test";

import {
  APPLICATION_LABEL,
  type HubResource,
  PLAN_RUN_LABEL,
  type Workflow,
  type WorkflowRun,
  bootMockApi,
  expect,
  fixtureGraph,
  hubAgenticGet,
  hubAgenticRequest,
  hubRequest,
  readMigrationViews,
  readPlan,
  readPlanRun,
  readPlanRuns,
  readPlans,
  startWorkflowRun,
  test,
} from "../support";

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

/** The execution resource collections. */
const EXECUTION_PATHS = ["/workflows", "/workflowruns", "/agentruns"];

test("400: bodies the strict decoder refuses store nothing", async ({
  page,
}) => {
  await bootMockApi(page);
  for (const path of [...CONFIG_PATHS, ...EXECUTION_PATHS]) {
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
  const [plan] = await readPlans(page);
  const usedAgent = plan.stages[0].agent.id;
  expect(
    (await hubAgenticRequest(page, "DELETE", `/agents/${usedAgent}`)).status
  ).toBe(204);
  expect(
    (await hubAgenticRequest(page, "GET", `/agents/${usedAgent}`)).status
  ).toBe(404);
  const [after] = await readPlans(page);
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
  for (const path of [
    "/workflows/nan",
    "/workflows/0",
    "/workflowruns/no-such-run",
    "/agentruns/no-such-run",
  ])
    expect((await hubAgenticRequest(page, "GET", path)).status, path).toBe(404);
});

/** The views of every application of the fixture graph, by id. */
const migrationViews = async (page: Page) => {
  const { applications } = await fixtureGraph(page);
  return readMigrationViews(
    page,
    applications.map(({ id }) => Number(id))
  );
};

/** The workflow runs, read back through the Hub route. */
const workflowRuns = (page: Page) =>
  hubAgenticGet<WorkflowRun[]>(page, "/workflowruns");

test("201: workflow runs posted with one plan run label read back as one plan run", async ({
  page,
}) => {
  await bootMockApi(page);
  // Ready applications with a default path: exactly one of their target
  // profiles has a migration plan, the same one.
  const views = await migrationViews(page);
  const ready = Object.values(views).filter(
    (view) => view.preflight === "ready" && view.plan != null
  );
  const planId = ready[0]?.plan?.id;
  const ids = ready
    .filter((view) => view.plan?.id === planId)
    .map((view) => view.application.id);
  expect(ids.length, "two ready applications on one plan").toBeGreaterThan(1);
  const planRunId = await startWorkflowRun(page, {
    planId: planId!,
    applicationId: ids[0],
    targetBranch: "x",
  });
  await startWorkflowRun(page, {
    planId: planId!,
    applicationId: ids[1],
    targetBranch: "x",
    planRunId,
  });
  const created = await hubAgenticGet<WorkflowRun>(
    page,
    `/workflowruns/${planRunId}-${ids[0]}`
  );
  expect(created.metadata.labels).toMatchObject({
    [PLAN_RUN_LABEL]: planRunId,
    [APPLICATION_LABEL]: String(ids[0]),
  });
  expect(created.spec.workflowRef).toBe(planId);
  const run = await readPlanRun(page, planRunId);
  expect(run.targetBranch).toBe("x");
  expect(run.planId).toBe(planId);
  expect(run.applications.map(({ id }) => id)).toEqual(ids.slice(0, 2));
  // The mock numbers a run it starts, as the plan runs list shows it.
  expect(run.name).toMatch(/^Run #\d+: /);
  expect(run.workflowRuns.map(({ metadata }) => metadata.name)).toEqual([
    `${planRunId}-${ids[0]}`,
    `${planRunId}-${ids[1]}`,
  ]);
});

test("201 with a target profile: the run keeps the pick; a profile of another archetype is 400", async ({
  page,
}) => {
  await bootMockApi(page);
  const views = await migrationViews(page);
  // A ready application whose target profiles run two plans: the client
  // makes the pick (`toPlanRunGroups`), the run carries it.
  const view = Object.values(views).find(
    (candidate) =>
      candidate.preflight === "ready" &&
      (candidate.migrationPaths ?? []).filter(({ plan }) => plan != null)
        .length > 1
  );
  expect(
    view,
    "an application with two runnable target profiles"
  ).toBeDefined();
  // No default path: the server does not guess.
  expect(view!.targetProfile).toBeUndefined();
  const [path] = view!.migrationPaths!.filter(({ plan }) => plan != null);
  const planRunId = await startWorkflowRun(page, {
    planId: path.plan!.id,
    applicationId: view!.application.id,
    targetProfile: { id: path.targetProfile.id },
  });
  const created = await hubAgenticGet<WorkflowRun>(
    page,
    `/workflowruns/${planRunId}-${view!.application.id}`
  );
  expect(created.spec.targetProfile?.id).toBe(path.targetProfile.id);
  expect((await readPlanRun(page, planRunId)).planId).toBe(path.plan!.id);

  const before = (await workflowRuns(page)).length;
  const foreign = await hubAgenticRequest<{ error: string }>(
    page,
    "POST",
    "/workflowruns",
    {
      metadata: {
        name: "foreign-profile",
        labels: { [APPLICATION_LABEL]: String(view!.application.id) },
      },
      spec: { workflowRef: path.plan!.id, targetProfile: { id: 99999 } },
    }
  );
  expect(foreign.status).toBe(400);
  expect((await workflowRuns(page)).length).toBe(before);
});

test("400 without an application, 404 without a workflow: a refused run stores nothing", async ({
  page,
}) => {
  await bootMockApi(page);
  const [plan] = await readPlans(page);
  const before = (await workflowRuns(page)).length;
  const noApplication = await hubAgenticRequest<{ error: string }>(
    page,
    "POST",
    "/workflowruns",
    { metadata: { name: "no-application" }, spec: { workflowRef: plan.id } }
  );
  expect(noApplication.status).toBe(400);
  expect(typeof noApplication.body.error).toBe("string");
  const noWorkflow = await hubAgenticRequest<{ error: string }>(
    page,
    "POST",
    "/workflowruns",
    {
      metadata: {
        name: "no-workflow",
        labels: { [APPLICATION_LABEL]: "1" },
      },
      spec: { workflowRef: "no-such-workflow" },
    }
  );
  expect(noWorkflow.status).toBe(404);
  expect((await workflowRuns(page)).length).toBe(before);
});

test("409: a decision on a stage that awaits none; 400 and 404 for a bad decision", async ({
  page,
}) => {
  await bootMockApi(page);
  const done = (await readPlanRuns(page)).find(
    (run) => run.status === "Succeeded"
  );
  expect(done).toBeDefined();
  const [workflowRun] = done!.workflowRuns;
  const stage = done!.stageRuns[0].stageId;
  const decide = (name: string, body: unknown) =>
    hubAgenticRequest<{ error: string }>(
      page,
      "POST",
      `/workflowruns/${name}/stages/${stage}/decision`,
      body
    );
  const response = await decide(workflowRun.metadata.name, {
    decision: "approve",
  });
  expect(response.status).toBe(409);
  expect(typeof response.body.error).toBe("string");
  expect(
    (await decide(workflowRun.metadata.name, { decision: "maybe" })).status
  ).toBe(400);
  expect((await decide("no-such-run", { decision: "approve" })).status).toBe(
    404
  );
  const after = await readPlanRun(page, done!.id);
  expect(after.stageRuns[0].status).toBe("Succeeded");
});

test("204: a decision on an awaiting stage approves it", async ({ page }) => {
  await bootMockApi(page, { scenario: "actionRequired" });
  const waiting = (await readPlanRuns(page)).find(
    (run) => run.status === "AwaitingApproval"
  );
  expect(waiting, "a run awaiting approval").toBeDefined();
  const stage = waiting!.stageRuns.find(
    ({ status }) => status === "AwaitingApproval"
  )!;
  const response = await hubAgenticRequest(
    page,
    "POST",
    `/workflowruns/${waiting!.workflowRuns[0].metadata.name}/stages/${stage.stageId}/decision`,
    { decision: "approve" }
  );
  expect(response.status).toBe(204);
  expect(response.body).toBeNull();
  const after = await readPlanRun(page, waiting!.id);
  expect(
    after.stageRuns.find(({ stageId }) => stageId === stage.stageId)?.status
  ).not.toBe("AwaitingApproval");
});

test("201: a created workflow is Konveyor-managed, joins no paths or runs, and resolves its skills", async ({
  page,
}) => {
  await bootMockApi(page);
  const source = (await readPlans(page)).find(
    (plan) => plan.migrationPaths.length > 0
  );
  expect(source, "a plan a target profile uses").toBeDefined();
  const workflow = await hubAgenticGet<Workflow>(
    page,
    `/workflows/${source!.id}`
  );
  const created = await hubAgenticRequest<Workflow>(
    page,
    "POST",
    "/workflows",
    {
      metadata: { name: "copy" },
      spec: { ...workflow.spec, displayName: "copy" },
    }
  );
  expect(created.status).toBe(201);
  expect(created.body.metadata.labels?.["konveyor.io/managed"]).toBe("true");
  // Paths and run counts are not fields of the workflow: they are joined
  // from the migration paths and the workflow runs.
  const plan = await readPlan(page, "copy");
  expect(plan.runCount).toBe(0);
  expect(plan.migrationPaths).toEqual([]);
  const resolved = await hubAgenticRequest<{
    stages: { skills: unknown[] }[];
    everyStage: { skills: unknown[] }[];
  }>(page, "POST", "/workflows/skills/resolve", {
    stages: plan.stages.map((stage) => ({
      agent: { id: stage.agent.id },
      name: stage.name,
    })),
    // Preview the new plan on the source plan's target profiles.
    targetProfiles: source!.migrationPaths.map(({ targetProfile }) => ({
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
    ...EXECUTION_PATHS,
    "/skillcollections/1",
    "/skillattachments",
    "/skills/1/workflows",
    "/workflows/1",
    "/workflowruns/run-1",
    "/migrationpaths",
    "/applicationmigrations?application=1",
    "/agentruns/run-1/logs?container=agent",
    "/agentruns/run-1/transcript?offset=0",
  ])
    expect((await hubAgenticRequest(page, "GET", path)).status, path).toBe(503);
});

/** A GET as text, with the headers the observability routes set. */
const getText = (page: Page, path: string) =>
  page.evaluate(async (url) => {
    const response = await fetch(url);
    return {
      status: response.status,
      contentType: response.headers.get("Content-Type"),
      logSource: response.headers.get("X-Log-Source"),
      transcriptStatus: response.headers.get("X-Transcript-Status"),
      text: await response.text(),
    };
  }, `/hub/agentic${path}`);

test("run observability: stage agent runs, transcript and logs by byte offset", async ({
  page,
}) => {
  await bootMockApi(page);
  const run = await readPlanRun(page, "1");
  const agentRuns = await resources(page, "/agentruns");
  // Each started stage names one AgentRun per application, labelled with
  // its workflow run.
  const started = run.stageRuns
    .filter((stage) => stage.status !== "Pending")
    .map((stage) => stage.stageId);
  expect(started.length).toBeGreaterThan(0);
  const named = run.workflowRuns.flatMap((workflowRun) =>
    (workflowRun.status?.stages ?? [])
      .filter((stage) => started.includes(stage.name))
      .map((stage) => ({ workflowRun, agentRunName: stage.agentRunName }))
  );
  expect(named).toHaveLength(
    started.length * Math.max(run.applications.length, 1)
  );
  for (const { workflowRun, agentRunName } of named) {
    const agentRun = agentRuns.find(
      ({ metadata }) => metadata.name === agentRunName
    );
    expect(agentRun, agentRunName).toBeDefined();
    expect(agentRun!.metadata.labels?.["konveyor.io/agentworkflowrun"]).toBe(
      workflowRun.metadata.name
    );
  }
  const name = named[0].agentRunName!;
  const resource = await hubAgenticGet<{
    kind: string;
    metadata: { name: string };
    status: { phase: string };
  }>(page, `/agentruns/${name}`);
  expect(resource.kind).toBe("AgentRun");
  expect(resource.metadata.name).toBe(name);
  // The recorded transcript: NDJSON lines from a line offset, the recording
  // status in a header.
  const transcript = await getText(
    page,
    `/agentruns/${name}/transcript?offset=0`
  );
  expect(transcript.status).toBe(200);
  expect(transcript.contentType).toContain("application/x-ndjson");
  expect(["complete", "incomplete", "skipped"]).toContain(
    transcript.transcriptStatus
  );
  expect(transcript.text === "" || transcript.text.endsWith("\n")).toBe(true);
  // Logs: text/plain from a byte offset, the source in a header. Both
  // containers of the pod have written.
  for (const container of ["skill-loader", "agent"]) {
    const logs = `/agentruns/${name}/logs?container=${container}`;
    const chunk = await getText(page, `${logs}&offset=0`);
    expect(chunk.status, container).toBe(200);
    expect(chunk.contentType, container).toContain("text/plain");
    expect(["live", "saved"], container).toContain(chunk.logSource);
    expect(chunk.text.length, container).toBeGreaterThan(0);
    // Offsets count UTF-8 bytes: from the end on, nothing is left.
    const end = Buffer.byteLength(chunk.text, "utf8");
    const rest = await getText(page, `${logs}&offset=${end}`);
    expect(rest).toMatchObject({ status: 200, text: "" });
    // Past the end: no text, not an error (the Hub seeks to the end).
    const pastEnd = await getText(page, `${logs}&offset=${end + 100}`);
    expect(pastEnd).toMatchObject({ status: 200, text: "" });
  }
  for (const path of [
    "/agentruns/no-such-run/logs?container=agent",
    "/agentruns/no-such-run/transcript?offset=0",
    `/agentruns/${name}/logs?container=sidecar`,
  ])
    expect((await getText(page, path)).status, path).toBe(404);
  expect(
    (await getText(page, `/agentruns/${name}/logs?container=agent&offset=-1`))
      .status
  ).toBe(400);
});
