import { AxiosError } from "axios";

import type {
  Agent,
  AgentTestRun,
  ApplicationMigrationView,
  PlanRun,
  ResolvePlanSkillsRequest,
  Skill,
  StageAgentRun,
} from "@app/agentic";
import {
  getAgentById,
  getAgentRunLog,
  getAgentRunTranscript,
  getAgentTestRuns,
  getAgents,
  getApplicationMigrations,
  getPlanRunAgentRuns,
  getPlanRuns,
  getSkillById,
  getSkillPlans,
  resolvePlanSkills,
} from "@app/api/rest/agentic";
import { server } from "@mocks/server";

import {
  agenticError,
  recordedUpdate,
  stubAgentic,
  stubAgenticError,
  stubAgenticPending,
} from ".";

/** An Agent as the Hub reads back (every field the adapter sets). */
const agent = (
  id: string,
  name: string,
  extra: Partial<Agent> = {}
): Agent => ({
  id,
  name,
  description: "",
  model: { id: "", name: "" },
  skills: [],
  skillCollections: [],
  prompt: "",
  capabilities: [],
  parameters: [],
  operatorManaged: false,
  createTime: undefined,
  updateTime: undefined,
  ...extra,
});

const skill = (
  id: string,
  name: string,
  extra: Partial<Skill> = {}
): Skill => ({
  id,
  name,
  description: "",
  sourceType: "inline",
  content: "",
  ...extra,
});

const t = ((key: string) => key) as never;

const planRun = (id: string, planId: string): PlanRun => ({
  id,
  name: `Run ${id}`,
  planId,
  planName: `Plan ${planId}`,
  applications: [{ id: Number(id), name: `app-${id}` }],
  status: "Running",
  targetBranch: "main",
  startedAt: "2026-11-10T10:00:00Z",
  stageRuns: [
    {
      stageId: "a",
      name: "Migrate",
      agent: { id: "7", name: "A" },
      instructions: "",
      requiresApproval: false,
      order: 0,
      status: "Running",
      startedAt: "2026-11-10T10:00:00Z",
    },
  ],
});

const stageAgentRun = (name: string, runId: string): StageAgentRun => ({
  name,
  runId,
  stageId: "a",
  application: { id: Number(runId), name: `app-${runId}` },
  phase: "Running",
  containers: ["skill-loader", "agent"],
});

const testRun = (id: string, agent: { id: string; name: string }) =>
  ({
    id,
    name: `test-${id}`,
    agent,
    task: "Try it.",
    phase: "Succeeded",
  }) satisfies AgentTestRun;

const migration: ApplicationMigrationView = {
  configured: true,
  intervention: "none",
  stages: [],
};

const statusOf = async (request: Promise<unknown>) => {
  try {
    await request;
    return 200;
  } catch (error) {
    return (error as AxiosError).response?.status;
  }
};

const messageOf = async (request: Promise<unknown>) => {
  try {
    await request;
    return undefined;
  } catch (error) {
    return (error as AxiosError<{ message?: string }>).response?.data?.message;
  }
};

describe("stubAgentic", () => {
  it("serves a collection as a list and by id, and 404 for an unknown id", async () => {
    stubAgentic(server, {
      agents: [agent("1", "Code Migrator"), agent("2", "Proposer")],
    });
    expect(await getAgents()).toEqual([
      agent("1", "Code Migrator"),
      agent("2", "Proposer"),
    ]);
    expect(await getAgentById("2")).toEqual(agent("2", "Proposer"));
    expect(await statusOf(getAgentById("9"))).toBe(404);
  });

  it("serves the configuration plane as Hub resources the adapters read back", async () => {
    const quarkus = skill("javaee-to-quarkus", "Java EE to Quarkus", {
      description: "Moves EJBs to CDI.",
      associations: [
        { scope: "agent", resource: { id: "2", name: "Proposer" } },
      ],
    });
    stubAgentic(server, {
      agents: [
        agent("1", "Code Migrator", {
          model: { id: "claude", name: "Claude" },
          skills: [{ id: "javaee-to-quarkus", name: "Java EE to Quarkus" }],
        }),
        agent("2", "Proposer"),
      ],
      skills: [quarkus],
    });
    const [migrator, proposer] = await getAgents();
    // The models list is not stubbed: it is made from the Agents' references.
    expect(migrator.model).toEqual({ id: "claude", name: "Claude" });
    expect(migrator.skills).toEqual([
      { id: "javaee-to-quarkus", name: "Java EE to Quarkus" },
    ]);
    // A Skill's agent association is the Agent's SkillCard reference.
    expect(proposer.skills).toEqual([
      { id: "javaee-to-quarkus", name: "Java EE to Quarkus" },
    ]);
    expect(await getSkillById("javaee-to-quarkus")).toMatchObject({
      name: "Java EE to Quarkus",
      description: "Moves EJBs to CDI.",
      associations: [
        { scope: "agent", resource: { id: "1", name: "Code Migrator" } },
        { scope: "agent", resource: { id: "2", name: "Proposer" } },
      ],
    });
  });

  it("filters lists by what the request asks for", async () => {
    stubAgentic(server, {
      planRuns: [planRun("1", "1"), planRun("2", "2")],
      agentTestRuns: [
        testRun("1", { id: "7", name: "A" }),
        testRun("2", { id: "8", name: "B" }),
      ],
      stageAgentRuns: [
        stageAgentRun("run-1-a", "1"),
        stageAgentRun("run-2-a", "2"),
      ],
      applicationMigrations: { 1: migration, 2: migration },
    });
    expect((await getPlanRuns("2")).map(({ id }) => id)).toEqual(["2"]);
    expect((await getPlanRuns()).map(({ id }) => id)).toEqual(["1", "2"]);
    expect((await getAgentTestRuns("7")).map(({ id }) => id)).toEqual(["1"]);
    expect((await getPlanRunAgentRuns("1")).map(({ name }) => name)).toEqual([
      "run-1-a",
    ]);
    expect(Object.keys(await getApplicationMigrations([2], t))).toEqual(["2"]);
  });

  it("calls a fixture function per request with what it asks", async () => {
    const requests: ResolvePlanSkillsRequest[] = [];
    const skillIds: string[] = [];
    stubAgentic(server, {
      planSkillsResolve: (request) => {
        requests.push(request);
        return { stages: [], everyStage: [{ skills: [] }] };
      },
      skillPlans: ({ skillId }) => {
        skillIds.push(skillId);
        return { plans: [] };
      },
    });
    const draft = {
      stages: [{ name: "Migrate", agent: { id: "1" } }],
    } as ResolvePlanSkillsRequest;
    expect(await resolvePlanSkills(draft)).toEqual({
      stages: [],
      everyStage: [{ skills: [] }],
    });
    expect(requests).toEqual([draft]);
    await getSkillPlans("13");
    expect(skillIds).toEqual(["13"]);
  });

  it("answers a failure a fixture returns, by id or for the list", async () => {
    stubAgentic(server, {
      agents: ({ id }) =>
        id != null ? agenticError(403, "Forbidden.") : [agent("1", "A")],
    });
    expect(await getAgents()).toHaveLength(1);
    expect(await statusOf(getAgentById("1"))).toBe(403);
    expect(await messageOf(getAgentById("1"))).toBe("Forbidden.");
  });

  it("overrides the groups a later call names, and only those", async () => {
    stubAgentic(server, {
      agents: [agent("1", "A")],
      planRuns: [planRun("1", "1")],
    });
    stubAgentic(server, { agents: [] });
    expect(await getAgents()).toEqual([]);
    expect(await getPlanRuns()).toHaveLength(1);
  });

  it("serves a transcript from the line offset asked for, with a line still being written", async () => {
    const lines = [
      recordedUpdate({ sessionUpdate: "status_message", text: "one" }),
      recordedUpdate({ sessionUpdate: "status_message", text: "two" }),
    ];
    const offsets: number[] = [];
    stubAgentic(server, {
      agentRunTranscripts: ({ offset }) => {
        offsets.push(offset);
        return { status: "recording", lines, partial: '{"t":"2026' };
      },
    });
    expect(await getAgentRunTranscript("run-1", 0)).toEqual({
      status: "recording",
      lines,
      nextOffset: 2,
    });
    expect(await getAgentRunTranscript("run-1", 1)).toEqual({
      status: "recording",
      lines: [lines[1]],
      nextOffset: 2,
    });
    expect(offsets).toEqual([0, 1]);
    expect(JSON.parse(lines[0])).toEqual({
      t: "2026-11-10T10:07:00Z",
      frame: {
        jsonrpc: "2.0",
        method: "session/update",
        params: { update: { sessionUpdate: "status_message", text: "one" } },
      },
    });
  });

  it("answers a transcript's skip reason, and no recording as a 404", async () => {
    stubAgentic(server, {
      agentRunTranscripts: ({ name }) =>
        name === "skipped"
          ? { status: "skipped", skipReason: "approve-mode" }
          : { status: "none" },
    });
    expect(await getAgentRunTranscript("skipped")).toEqual({
      status: "skipped",
      skipReason: "approve-mode",
      lines: [],
      nextOffset: 0,
    });
    expect(await statusOf(getAgentRunTranscript("missing"))).toBe(404);
  });

  it("serves a log from the byte offset asked for, and 404 for a container without one", async () => {
    stubAgentic(server, {
      agentRunLogs: {
        agent: { text: "é\nok\n", complete: true },
        "skill-loader": { text: "loading\n" },
      },
    });
    // A complete log is the saved one: the run ended.
    expect(await getAgentRunLog({ name: "run-1", container: "agent" })).toEqual(
      {
        container: "agent",
        source: "saved",
        offset: 0,
        nextOffset: 6,
        text: "é\nok\n",
        complete: true,
      }
    );
    expect(
      await getAgentRunLog({ name: "run-1", container: "skill-loader" })
    ).toMatchObject({ source: "live", complete: false });
    expect(
      await getAgentRunLog({ name: "run-1", container: "agent", offset: 3 })
    ).toMatchObject({ offset: 3, nextOffset: 6, text: "ok\n" });
    expect(
      await getAgentRunLog({ name: "run-1", container: "agent", offset: 9 })
    ).toMatchObject({ offset: 9, nextOffset: 9, text: "" });
    expect(
      await statusOf(getAgentRunLog({ name: "run-1", container: "loader" }))
    ).toBe(404);
  });
});

describe("stubAgenticError", () => {
  it("fails every read of the group", async () => {
    stubAgenticError(server, "agents", 500, "Down.");
    expect(await statusOf(getAgents())).toBe(500);
    expect(await statusOf(getAgentById("1"))).toBe(500);
    expect(await messageOf(getAgents())).toBe("Down.");
  });
});

describe("stubAgenticPending", () => {
  it("holds the reads until released, then serves the earlier stub", async () => {
    stubAgentic(server, { agents: [agent("1", "A")] });
    const release = stubAgenticPending(server, "agents");
    let settled = false;
    const list = getAgents().then((agents) => {
      settled = true;
      return agents;
    });
    // If the test fails before the release, the held read ends with a 503.
    list.catch(() => undefined);
    for (let turn = 0; turn < 5; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(settled).toBe(false);
    release();
    expect(await list).toEqual([agent("1", "A")]);
  });
});

describe("stubAgenticPending after a test", () => {
  let heldRead: Promise<number | undefined> = Promise.resolve(undefined);

  it("leaves a read held at the end of a test", () => {
    stubAgentic(server, { agents: [agent("1", "A")] });
    stubAgenticPending(server, "agents");
    heldRead = statusOf(getAgents());
  });

  it("answered that read with a 503 when the test ended", async () => {
    expect(await heldRead).toBe(503);
  });
});
