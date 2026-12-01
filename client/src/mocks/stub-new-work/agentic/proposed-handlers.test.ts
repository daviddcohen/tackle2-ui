/**
 * The proposed routes, driven through the REST client and as raw HTTP:
 * they answer from the same catalog and plan runs as the Hub routes.
 */
import axios, { isAxiosError } from "axios";

import {
  getAvailableModels,
  getModels,
  getSkillById,
  setDefaultModel,
  updateSkill,
} from "@app/api/rest/agentic";
import {
  PROPOSED_AGENTIC_PATHS as P,
  pathOf,
} from "@app/api/rest/agentic/paths";
import { server } from "@mocks/server";

import handlers from "./crd/handlers";
import { db, resetAgenticDb } from "./db";
import {
  getPlanRun,
  listMigrationPaths,
  resetExecutionWorld,
  workflowRunNameOf,
} from "./execution";
import { setMockWorld } from "./mock-world";

const statusOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (error) {
    if (isAxiosError(error)) return error.response?.status;
    throw error;
  }
};

beforeEach(() => {
  server.use(...handlers);
  resetAgenticDb();
  resetExecutionWorld();
  setMockWorld({ scenario: "configured", stage: 1 });
});

describe("the default Model setting", () => {
  it("reads and writes the default as a Gateway name", async () => {
    const { data } = await axios.get(P.defaultGateway);
    expect(db.models.find(({ id }) => id === data)?.isOrganizationDefault).toBe(
      true
    );
    const other = db.models.find(({ id }) => id !== data)!;
    await setDefaultModel(other.id);
    expect((await axios.get(P.defaultGateway)).data).toBe(other.id);
    expect(
      (await getModels()).filter((model) => model.isOrganizationDefault)
    ).toEqual([expect.objectContaining({ id: other.id })]);
  });

  it("reads an empty name without a default", async () => {
    db.models.forEach((model) => {
      model.isOrganizationDefault = false;
    });
    expect((await axios.get(P.defaultGateway)).data).toBe("");
  });

  it("stores any value, as the Hub's settings PUT does", async () => {
    const put = (body: unknown) =>
      axios.put(P.defaultGateway, JSON.stringify(body), {
        headers: { "Content-Type": "application/json" },
      });
    // A name no Gateway has clears the default.
    expect((await put("nope")).status).toBe(204);
    expect((await axios.get(P.defaultGateway)).data).toBe("");
    expect(
      (await getModels()).filter((model) => model.isOrganizationDefault)
    ).toEqual([]);
    const name = db.models[0].id;
    await put(name);
    expect((await axios.get(P.defaultGateway)).data).toBe(name);
    // Not a name: the UI reads it as no default.
    expect((await put({ name })).status).toBe(204);
    expect((await axios.get(P.defaultGateway)).data).toBe("");
  });
});

describe("provider models", () => {
  it("lists what a provider's endpoint offers, and 404s an unknown one", async () => {
    expect((await getAvailableModels("1")).length).toBeGreaterThan(0);
    expect(await statusOf(getAvailableModels("9999"))).toBe(404);
    setMockWorld({ scenario: "initial" });
    expect(await statusOf(getAvailableModels("1"))).toBe(404);
  });
});

describe("skill attachments", () => {
  it("replaces a skill's Hub-scope attachments and keeps its agents", async () => {
    const skill = db.skills.find(({ id }) =>
      db.agents.some((agent) => agent.skills.some((s) => s.id === id))
    )!;
    const read = await getSkillById(skill.id);
    const agentScope = (read.associations ?? []).filter(
      ({ scope }) => scope === "agent"
    );
    expect(agentScope.length).toBeGreaterThan(0);

    await updateSkill({
      ...read,
      associations: [
        ...agentScope.map(({ resource }) => ({
          scope: "agent" as const,
          resource: { id: String(resource.id) },
        })),
        { scope: "application" as const, resource: { id: 1 } },
      ],
    });

    const after = await getSkillById(skill.id);
    expect(
      (after.associations ?? []).filter(({ scope }) => scope !== "agent")
    ).toEqual([
      { scope: "application", resource: expect.objectContaining({ id: 1 }) },
    ]);
    expect(
      (after.associations ?? [])
        .filter(({ scope }) => scope === "agent")
        .map(({ resource }) => resource.id)
        .sort()
    ).toEqual(agentScope.map(({ resource }) => resource.id).sort());
  });

  it("answers 400 for a bad body and 404 for an unknown skill", async () => {
    expect(
      await statusOf(
        axios.put(P.skillCardAttachments.replace(":name", "1"), {})
      )
    ).toBe(400);
    expect(
      await statusOf(
        axios.put(P.skillCardAttachments.replace(":name", "9999"), {
          attachments: [],
        })
      )
    ).toBe(404);
  });
});

describe("execution routes", () => {
  it("resolves a draft workflow's skills, and 400s a malformed body", async () => {
    const { data } = await axios.post(P.workflowSkillsResolve, {
      stages: [{ name: "Only", agent: { id: "2" } }],
    });
    expect(data.stages.map(({ name }: { name: string }) => name)).toEqual([
      "Only",
    ]);
    expect(
      await statusOf(
        axios.post(P.workflowSkillsResolve, "{", {
          headers: { "Content-Type": "application/json" },
          transformRequest: (body) => body,
        })
      )
    ).toBe(400);
    expect(
      await statusOf(axios.post(P.workflowSkillsResolve, { stages: {} }))
    ).toBe(400);
  });

  it("lists the migration paths, archetypes by name and then profiles", async () => {
    const { data } = await axios.get(P.migrationPaths);
    expect(data).toEqual(listMigrationPaths());
    expect(data[0]).toMatchObject({
      archetype: { id: expect.any(Number) },
      targetProfile: { id: expect.any(Number) },
      applications: expect.any(Array),
    });
    setMockWorld({ apiError: true });
    expect(await statusOf(axios.get(P.migrationPaths))).toBe(503);
  });

  it("assigns a workflow to a target profile by name", async () => {
    const put = (id: number, profile: number, body: unknown) =>
      axios.put(pathOf(P.targetProfileWorkflow, { id, profile }), body);
    const before = listMigrationPaths().find(
      (path) => path.archetype.id === 1 && path.targetProfile.id === 12
    );
    const other = db.plans.find(({ id }) => id !== before?.workflow)!.id;
    expect((await put(1, 12, { name: other })).status).toBe(204);
    expect(
      listMigrationPaths().find(
        (path) => path.archetype.id === 1 && path.targetProfile.id === 12
      )?.workflow
    ).toBe(other);
    expect(await statusOf(put(1, 12, { name: "" }))).toBe(400);
    expect(await statusOf(put(1, 12, {}))).toBe(400);
    expect(await statusOf(put(1, 12, { name: "9999" }))).toBe(404);
    expect(await statusOf(put(9999, 12, { name: "3" }))).toBe(404);
    // A target profile of another archetype.
    expect(await statusOf(put(2, 11, { name: "3" }))).toBe(404);
    // `initial` hides the seeded workflows.
    setMockWorld({ scenario: "initial" });
    expect(await statusOf(put(1, 12, { name: "3" }))).toBe(404);
  });

  it("takes a stage decision once, accepts it again, and refuses the other one", async () => {
    setMockWorld({ scenario: "actionRequired", stage: 1 });
    const decide = (name: string, stage: string, body: unknown) =>
      axios.post(pathOf(P.stageDecision, { name, stage }), body);
    expect(getPlanRun("2").stageRuns[0].status).toBe("AwaitingApproval");
    // The decision is per workflow run: only the first application's waits
    // in the mock, so another application's run has nothing to decide.
    const [, other] = getPlanRun("2").applications;
    const otherRun = workflowRunNameOf("2", other.id, 1);
    expect(await statusOf(decide(otherRun, "4", { decision: "approve" }))).toBe(
      409
    );
    expect(getPlanRun("2").stageRuns[0].status).toBe("AwaitingApproval");
    expect((await decide("run-2", "4", { decision: "approve" })).status).toBe(
      204
    );
    expect(getPlanRun("2").stageRuns[0].status).toBe("Succeeded");
    // A retry of the same decision is a 204.
    expect((await decide("run-2", "4", { decision: "approve" })).status).toBe(
      204
    );
    expect(await statusOf(decide(otherRun, "4", { decision: "approve" }))).toBe(
      409
    );
    const conflict = decide("run-2", "4", { decision: "reject" });
    expect(await statusOf(conflict)).toBe(409);
    expect(
      await conflict.catch(
        (error) => (error as { response: { data: unknown } }).response.data
      )
    ).toEqual({ error: expect.any(String) });
    // A stage that never waited for a decision.
    expect(await statusOf(decide("run-2", "6", { decision: "approve" }))).toBe(
      409
    );
    expect(
      await statusOf(decide("run-2", "nope", { decision: "approve" }))
    ).toBe(404);
    expect(await statusOf(decide("nope", "4", { decision: "approve" }))).toBe(
      404
    );
    expect(await statusOf(decide("run-2", "4", { decision: "maybe" }))).toBe(
      400
    );
  });

  it("serves the migration view of the asked applications", async () => {
    setMockWorld({ scenario: "running", stage: 2 });
    const { data } = await axios.get(P.applicationMigrations, {
      params: { application: "1,4,nope" },
    });
    expect(
      data.map(
        ({ application }: { application: { id: number } }) => application
      )
    ).toEqual([
      { id: 1, name: expect.any(String) },
      { id: 4, name: expect.any(String) },
    ]);
    expect((await axios.get(P.applicationMigrations)).data).toEqual([]);
  });

  it("serves an agent run's log as text from a byte offset, with its source", async () => {
    const name = "run-1-validate";
    const read = (params: Record<string, unknown>) =>
      axios.get<string>(pathOf(P.agentRunLogs, { name }), {
        params,
        responseType: "text",
      });
    const whole = await read({ container: "agent" });
    expect(whole.headers["content-type"]).toBe("text/plain; charset=utf-8");
    expect(whole.headers["x-log-source"]).toBe("saved");
    expect(whole.data.length).toBeGreaterThan(7);
    // The agent's container when none is given.
    expect((await read({})).data).toBe(whole.data);
    expect((await read({ container: "agent", offset: 7 })).data).toBe(
      whole.data.slice(7)
    );
    expect(
      (await read({ container: "agent", offset: whole.data.length + 5 })).data
    ).toBe("");
    expect(await statusOf(read({ container: "sidecar" }))).toBe(404);
    expect(await statusOf(read({ container: "agent", offset: "x" }))).toBe(400);
    expect(
      await statusOf(
        axios.get(pathOf(P.agentRunLogs, { name: "nope" }), {
          params: { container: "agent" },
        })
      )
    ).toBe(404);
  });

  it("serves a recorded transcript as NDJSON, with its status in headers", async () => {
    const read = (name: string) =>
      axios.get<string>(pathOf(P.agentRunTranscript, { name }), {
        responseType: "text",
      });
    const recorded = await read("run-1-validate");
    expect(recorded.headers["content-type"]).toBe("application/x-ndjson");
    expect(recorded.headers["x-transcript-status"]).toBe("complete");
    const lines = recorded.data.split("\n").filter((line) => line !== "");
    expect(lines.length).toBeGreaterThan(2);
    lines.forEach((line) => expect(() => JSON.parse(line)).not.toThrow());
    const skipped = await read("run-1-prepare-proposal");
    expect(skipped.headers["x-transcript-status"]).toBe("skipped");
    expect(skipped.headers["x-transcript-skip-reason"]).toBe("approve mode");
    expect(skipped.data).toBe("");
    expect(await statusOf(read("nope"))).toBe(404);
  });
});
