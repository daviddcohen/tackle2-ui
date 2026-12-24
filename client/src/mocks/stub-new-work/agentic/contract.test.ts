/**
 * The development mock stands in for the Hub in the browser specs and when
 * you run the UI without one. If it accepts what the Hub refuses, a broken
 * page looks right. These tests call its routes over HTTP and check what a
 * real Hub answers and, for the proposed routes, what
 * `api/agentic/proposed.ts` documents.
 */
import axios, { isAxiosError } from "axios";

import type { ObjectMeta } from "@app/api/agentic/contract";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
  pathOf,
} from "@app/api/rest/agentic/paths";
import { server } from "@mocks/server";

import { agenticHandlers } from "./crd/handlers";
import { resetAgenticDb } from "./db";
import { resetExecutionWorld } from "./execution";
import { MOCK_SCENARIOS, setMockWorld } from "./mock-world";

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (isAxiosError(error)) {
      return {
        status: error.response?.status,
        error: (error.response?.data as { error?: string })?.error,
      };
    }
    throw error;
  }
  throw new Error("the request succeeded");
};

const statusOf = async (promise: Promise<unknown>) =>
  (await failure(promise)).status;

const post = (path: string, spec: object, metadata: object = {}) =>
  axios.post(path, { metadata: { name: "x", ...metadata }, spec });

/** The name of a seeded run of Java EE to Quarkus on one application. */
const seededRun = async (application: string): Promise<string> =>
  (await axios.get(H.workflowRuns)).data.find(
    ({ metadata: { name, labels } }: { metadata: ObjectMeta }) =>
      name?.startsWith("java-ee-to-quarkus-") &&
      labels?.["konveyor.io/application"] === application
  ).metadata.name;

beforeEach(() => {
  resetAgenticDb();
  resetExecutionWorld();
  setMockWorld({ scenario: "configured", stage: 1 });
});

describe("the Hub's own routes, as a real Hub answers them", () => {
  beforeEach(() =>
    server.use(...agenticHandlers({ hub: true, proposed: false }))
  );

  const AGENT = { image: "quay.io/example/agent:1" };
  const REFUSED: [string, string, string, object, string][] = [
    [
      "a stage that may take no turns",
      H.workflows,
      "AgentWorkflow",
      { stages: [{ name: "a", agentRef: "2", execution: { maxTurns: 0 } }] },
      "spec.stages[0].execution.maxTurns: Invalid value: 0: spec.stages[0].execution.maxTurns in body should be greater than or equal to 1",
    ],
    [
      "a skill with no source",
      H.skills,
      "SkillCard",
      {},
      "spec: Invalid value: exactly one of image, source, or inline must be set",
    ],
    [
      "a required parameter with a default",
      H.agents,
      "Agent",
      { ...AGENT, params: [{ name: "depth", required: true, default: "3" }] },
      "spec.params[0]: Invalid value: a parameter with a default value cannot be required",
    ],
  ];

  it.each(REFUSED)(
    "refuse %s with a 500 and store nothing",
    async (_case, path, kind, spec, cause) => {
      expect(await failure(post(path, spec))).toEqual({
        status: 500,
        error: `${kind}.konveyor.io "x" is invalid: ${cause}`,
      });
      expect(await statusOf(axios.get(`${path}/x`))).toBe(404);
    }
  );

  it("refuse a value of the wrong type, and a field no Hub knows yet, with a 400", async () => {
    expect(await failure(post(H.skills, { inline: 7 }))).toEqual({
      status: 400,
      error:
        "json: cannot unmarshal number into Go struct field spec.inline of type string",
    });
    expect(
      await failure(post(H.agents, { ...AGENT, displayName: "Agent" }))
    ).toEqual({ status: 400, error: 'json: unknown field "displayName"' });
  });

  it("serve no field that is only proposed", async () => {
    const read = async (path: string) => (await axios.get(path)).data[0];
    expect((await read(H.workflows)).spec).not.toHaveProperty("displayName");
    const run = await read(H.workflowRuns);
    expect(run.spec).not.toHaveProperty("targetProfile");
    expect(run.status.stages[0]).not.toHaveProperty("commits");
    expect((await read(H.agentRuns)).status).not.toHaveProperty("usage");
  });

  it("create with a 201, replace the whole spec with a 204, and delete with a 204", async () => {
    const path = `${H.agents}/x`;
    expect(
      (await post(H.agents, { ...AGENT, prompt: "Migrate." })).status
    ).toBe(201);
    expect(await failure(post(H.agents, AGENT))).toEqual({
      status: 500,
      error: 'agents.konveyor.io "x" already exists',
    });

    // A PUT the CRD refuses changes nothing.
    expect(await statusOf(axios.put(path, { spec: {} }))).toBe(500);
    expect((await axios.get(path)).data.spec.prompt).toBe("Migrate.");

    const execution = { maxTurns: 80 };
    const put = await axios.put(path, {
      metadata: { name: "renamed" },
      spec: { ...AGENT, execution },
    });
    expect(put.status).toBe(204);
    const { data } = await axios.get(path);
    // The prompt the PUT left out is gone, and the name stays.
    expect(data.spec).toEqual({ ...AGENT, execution });
    expect(data.metadata).toMatchObject({
      name: "x",
      labels: { "konveyor.io/managed": "true" },
    });

    expect((await axios.delete(path)).status).toBe(204);
    expect(await failure(axios.get(path))).toEqual({
      status: 404,
      error: 'agents.konveyor.io "x" not found',
    });
    expect(await statusOf(axios.put(path, { spec: AGENT }))).toBe(404);
    // Deleting an unknown name is a 204 too.
    expect((await axios.delete(path)).status).toBe(204);
  });

  it("delete what is in use, and keep the references to it", async () => {
    const workflow = `${H.workflows}/java-ee-to-quarkus`;
    const { data: before } = await axios.get(workflow);
    const agent = `${H.agents}/${before.spec.stages[0].agentRef}`;
    expect((await axios.delete(agent)).status).toBe(204);
    expect(await statusOf(axios.get(agent))).toBe(404);
    expect((await axios.get(workflow)).data.spec).toEqual(before.spec);
  });

  it("name a run from its generateName, keep its labels and add the Hub's address and token", async () => {
    const { status, data } = await axios.post(H.workflowRuns, {
      metadata: {
        generateName: "java-ee-to-quarkus-",
        labels: { "konveyor.io/application": "1", team: "payments" },
      },
      spec: { workflowRef: "java-ee-to-quarkus" },
    });
    expect(status).toBe(201);
    expect(data.metadata).toMatchObject({
      name: expect.stringMatching(/^java-ee-to-quarkus-[a-z0-9]{5}$/),
      labels: { "konveyor.io/application": "1", team: "payments" },
    });
    expect(data.spec).toMatchObject({
      env: [{ name: "HUB_BASE_URL", value: expect.any(String) }],
      envFrom: [
        { secretRef: { name: expect.stringMatching(/^agentic-run-/) } },
      ],
    });
  });

  it.each(Object.values(H))(
    "hold only seeded resources that the CRD takes: %s",
    async (path) => {
      let count = 0;
      // `initial` hides them; the scale worlds hold too many to post each.
      for (const scenario of MOCK_SCENARIOS.filter(
        (name) => !["initial", "scale", "scaleWide"].includes(name)
      )) {
        setMockWorld({ scenario, stage: 1 });
        const { data } =
          await axios.get<{ metadata: { name: string }; spec: object }[]>(path);
        count += data.length;
        for (const { metadata, spec } of data) {
          // A create checks the spec before the name, so "already exists" means
          // the spec is valid.
          expect(
            (await failure(post(path, spec, { name: metadata.name }))).error
          ).toMatch(/already exists$/);
        }
      }
      expect(count).toBeGreaterThan(0);
    }
  );
});

// The shapes and statuses of `PROPOSED_AGENTIC_PATHS` and `api/agentic/proposed.ts`.
describe("the proposed routes, as documented", () => {
  beforeEach(() =>
    server.use(...agenticHandlers({ hub: true, proposed: true }))
  );

  it.each([
    [P.providers, ["metadata", "spec"]],
    [pathOf(P.providerModels, { name: "1" }), ["id", "displayName"]],
    [P.skillAttachments, ["skill", "scope", "resource"]],
    [P.migrationPaths, ["archetype", "targetProfile", "applications"]],
    [`${P.applicationMigrations}?application=1`, ["application", "stages"]],
  ])("list %s", async (path, fields) => {
    const { data } = await axios.get<object[]>(path);
    expect(data.length).toBeGreaterThan(0);
    data.forEach((item) =>
      expect(Object.keys(item)).toEqual(expect.arrayContaining(fields))
    );
  });

  it("refuse a field no Hub knows inside a plan's stage", async () => {
    const stage = { name: "a", agentRef: "2", colour: "red" };
    expect(await statusOf(post(H.workflows, { stages: [stage] }))).toBe(400);
  });

  it("serve and change the default Gateway as a name", async () => {
    const read = async () => (await axios.get(P.defaultGateway)).data;
    const seeded = await read();
    const other = (await axios.get(H.gateways)).data
      .map(({ metadata }: { metadata: ObjectMeta }) => metadata.name)
      .find((name: string) => name !== seeded);
    const put = await axios.put(P.defaultGateway, JSON.stringify(other), {
      headers: { "Content-Type": "application/json" },
    });
    expect(put.status).toBe(204);
    expect(await read()).toBe(other);
  });

  it("change a skill's owners from either side, and refuse an unknown owner whole", async () => {
    await post(H.skills, { inline: "# Rules" });
    const ownersOf = async (name: string) =>
      (await axios.get(P.skillAttachments)).data
        .filter(({ skill }: { skill: string }) => skill === name)
        .map(({ resource }: { resource: { id: number } }) => resource.id);
    const add = (...ids: number[]) =>
      axios.patch(pathOf(P.skillCardAttachments, { name: "x" }), {
        add: ids.map((id) => ({ scope: "archetype", resource: { id } })),
        remove: [],
      });
    expect(await statusOf(add(1, 9999))).toBe(404);
    expect(await ownersOf("x")).toEqual([]);
    expect((await add(1)).status).toBe(204);
    expect(await ownersOf("x")).toEqual([1]);

    // An owner's PUT replaces its set.
    for (const [path, skills, owners] of [
      [pathOf(P.archetypeSkills, { id: 1 }), [], []],
      [pathOf(P.targetProfileSkills, { id: 1, profile: 11 }), ["x"], [11]],
      [pathOf(P.applicationSkills, { id: 3 }), ["x"], [11, 3]],
    ] as const) {
      const body = { skills: skills.map((name) => ({ name })) };
      expect((await axios.put(path, body)).status).toBe(204);
      expect(await ownersOf("x")).toEqual(owners);
    }
  });

  it("say what skills a plan gets and from where, and which plans use a skill", async () => {
    const { data } = await axios.post(P.workflowSkillsResolve, {
      stages: [{ name: "Validate", agent: { id: "3" } }],
      targetProfiles: [{ id: 31 }],
    });
    expect(data.stages).toMatchObject([{ name: "Validate" }]);
    const from = expect.arrayContaining([
      expect.objectContaining({ kind: expect.any(String) }),
    ]);
    expect(data.stages[0].skills[0]).toMatchObject({
      skill: { id: "15" },
      from,
    });
    expect(data.everyStage[0].skills[0]).toMatchObject({ from });
    const path = (name: string) => pathOf(P.skillWorkflows, { name });
    const { plans } = (await axios.get(path("15"))).data;
    expect(plans[0]).toMatchObject({
      plan: { id: expect.any(String), name: expect.any(String) },
      placements: [{ from }],
    });
    expect(await statusOf(axios.get(path("gone")))).toBe(404);
  });

  it("set and clear the plan of one target profile", async () => {
    const url = (id: number, profile: number) =>
      pathOf(P.targetProfileWorkflow, { id, profile });
    const read = async () =>
      (await axios.get(P.migrationPaths)).data.find(
        ({ targetProfile }: { targetProfile: { id: number } }) =>
          targetProfile.id === 11
      ).workflow;
    const name = "spring-boot-to-quarkus";
    expect((await axios.put(url(1, 11), { name })).status).toBe(204);
    expect(await read()).toBe(name);
    expect(await statusOf(axios.put(url(1, 11), { name: "" }))).toBe(400);
    expect(await statusOf(axios.put(url(1, 11), { name: "gone" }))).toBe(404);
    // Target profile 11 is archetype 1's.
    expect(await statusOf(axios.put(url(2, 11), { name }))).toBe(404);
    expect((await axios.delete(url(1, 11), { params: { name } })).status).toBe(
      204
    );
    expect(await read()).toBeUndefined();
  });

  it("take one decision on a stage that waits, and cancel a run", async () => {
    // A stage that succeeded without waiting takes none.
    const done = { name: await seededRun("3"), stage: "validate" };
    expect(
      await statusOf(
        axios.post(pathOf(P.stageDecision, done), { decision: "approve" })
      )
    ).toBe(409);

    setMockWorld({ scenario: "actionRequired", stage: 1 });
    const name = await seededRun("1");
    const read = async () =>
      (await axios.get(`${H.workflowRuns}/${name}`)).data;
    const { stages } = (await read()).status;
    const [stage, next] = stages.map((entry: { name: string }) => entry.name);
    expect(stages[0].awaitingDecision).toEqual({ since: expect.any(String) });
    const decide = (decision: string, on = stage) =>
      axios.post(pathOf(P.stageDecision, { name, stage: on }), { decision });

    expect(await statusOf(decide("maybe"))).toBe(400);
    expect(await statusOf(decide("approve", "gone"))).toBe(404);
    expect((await decide("approve")).status).toBe(204);
    // Repeating the decision is a 204. The opposite one is a 409, and so is a
    // decision on the stage that now runs.
    expect((await decide("approve")).status).toBe(204);
    expect(await statusOf(decide("reject"))).toBe(409);
    expect(await statusOf(decide("approve", next))).toBe(409);
    const decided = (await read()).status.stages;
    // The wait stays readable, and is no part of the stage's time.
    expect(decided[0]).toMatchObject({
      approvedAt: expect.any(String),
      awaitingDecision: stages[0].awaitingDecision,
      completionTime: stages[0].awaitingDecision.since,
    });
    expect(decided[1].phase).toBe("Running");

    const cancel = await axios.put(pathOf(P.workflowRunCancel, { name }));
    expect(cancel.status).toBe(202);
    expect(await read()).toMatchObject({
      spec: { cancel: true },
      status: {
        phase: "Cancelled",
        stages: [{ phase: "Succeeded" }, { phase: "Cancelled" }, {}],
      },
    });
  });

  it("serve a log and a transcript, with their state in headers", async () => {
    const run = await seededRun("3");
    const read = (route: string, stage: string, params: object = {}) =>
      axios.get<string>(pathOf(route, { name: `${run}-${stage}` }), {
        params,
        responseType: "text",
      });
    const log = await read(P.agentRunLogs, "validate");
    const lines = log.data.split("\n");
    expect(log.headers).toMatchObject({
      "content-type": "text/plain; charset=utf-8",
      "x-log-source": "saved",
      "x-log-lines": String(lines.length - 1),
    });
    expect((await read(P.agentRunLogs, "validate", { line: 3 })).data).toBe(
      lines.slice(3).join("\n")
    );
    expect(
      await statusOf(read(P.agentRunLogs, "validate", { offset: -1 }))
    ).toBe(400);
    expect(await statusOf(read(P.agentRunLogs, "gone"))).toBe(404);

    const transcript = await read(P.agentRunTranscript, "validate");
    expect(transcript.headers).toMatchObject({
      "content-type": "application/x-ndjson",
      "x-transcript-status": "complete",
    });
    const recorded = transcript.data.trimEnd().split("\n");
    recorded.forEach((line) => JSON.parse(line));
    const skipped = await read(P.agentRunTranscript, "prepare-proposal");
    expect(skipped.data).toBe("");
    expect(skipped.headers).toMatchObject({
      "x-transcript-status": "skipped",
      "x-transcript-skip-reason": "approveMode",
    });
    expect(await statusOf(read(P.agentRunTranscript, "gone"))).toBe(404);
  });
});
