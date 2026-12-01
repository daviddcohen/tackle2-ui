/**
 * The execution plane served as Hub resources: what `execution.ts`, the
 * catalog and `observability.ts` hold must read back the same through the
 * Hub routes and the read adapters (the REST client), and the routes must
 * answer with the Hub's semantics.
 */
import axios, { isAxiosError } from "axios";

import {
  type PlanRun,
  type StageAgentRun,
  withStageAgentRuns,
} from "@app/agentic";
import type * as Crd from "@app/api/agentic/contract";
import type {
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
} from "@app/api/agentic/proposed";
import {
  getAgentTestRuns,
  getMigrationPlanById,
  getMigrationPlans,
  getPlanRunAgentRuns,
  getPlanRunById,
  getPlanRuns,
} from "@app/api/rest/agentic";
import { HUB_AGENTIC_PATHS as H } from "@app/api/rest/agentic/paths";
import { server } from "@mocks/server";
import applications from "@mocks/stub-new-work/applications";

import * as catalog from "../catalog";
import { db, resetAgenticDb } from "../db";
import * as execution from "../execution";
import { type MockScenario, setMockWorld } from "../mock-world";
import * as observability from "../observability";

import { agenticHandlers } from "./handlers";

const statusOf = async (promise: Promise<{ status: number }>) => {
  try {
    return (await promise).status;
  } catch (error) {
    if (isAxiosError(error)) return error.response?.status;
    throw error;
  }
};

const serve = (proposed = true) =>
  server.use(...agenticHandlers({ hub: true, proposed }), ...applications);

const now = Date.parse("2026-10-01T09:00:00Z");

beforeEach(() => {
  jest.spyOn(Date, "now").mockImplementation(() => now);
  serve();
  resetAgenticDb();
  execution.resetExecutionWorld();
  setMockWorld({ scenario: "configured", stage: 1 });
});

afterEach(() => jest.restoreAllMocks());

const WORLDS: [MockScenario, number][] = [
  ["configured", 1],
  ["queued", 1],
  ["running", 1],
  ["running", 2],
  ["running", 3],
  ["actionRequired", 1],
  ["failed", 1],
  ["completed", 1],
];

/**
 * A stage agent run without the session messages the stage carries and,
 * before its first usage update, the context size only its Gateway gives:
 * the mock's AgentRuns name their Gateway by the model's slug and its
 * Gateways list names them by id, so the REST client's join misses there
 * (a gap of the mock alone).
 */
const comparable = ({
  liveMessages: _live,
  usage,
  ...agentRun
}: StageAgentRun) => {
  if (usage?.contextUsed != null) return { ...agentRun, usage };
  const { contextSize: _gateway, ...reported } = usage ?? {};
  return Object.keys(reported).length > 0
    ? { ...agentRun, usage: reported }
    : agentRun;
};

/**
 * A plan run read back without each application's part of its stages
 * (`StageRun.applicationStatuses`): the Hub's workflow runs give them, and
 * the mock's model keeps one stage state per plan run, from which it writes
 * each application's part (`applicationStageOf`).
 */
const withoutParts = (run: PlanRun): PlanRun => ({
  ...run,
  stageRuns: run.stageRuns.map(
    ({ applicationStatuses: _parts, ...stageRun }) => stageRun
  ),
});

describe.each(WORLDS)("round trip in %s (stage %i)", (scenario, stage) => {
  beforeEach(() => setMockWorld({ scenario, stage }));

  it("reads every plan run back as execution.ts serves it", async () => {
    const runs = execution.listPlanRuns();
    for (const run of runs) {
      // A failed stage's output is its AgentRun's, read apart and merged
      // in (useFetchPlanRun).
      expect(
        withoutParts(
          withStageAgentRuns(
            await getPlanRunById(run.id),
            await getPlanRunAgentRuns(run.id)
          )
        )
      ).toEqual(execution.getPlanRun(run.id));
    }
    // A list reads no stage AgentRuns, so a failed stage has no output.
    const withoutOutput = (list: typeof runs) =>
      list.map((run) => ({
        ...run,
        stageRuns: run.stageRuns.map(({ output: _output, ...stage }) => stage),
      }));
    expect(withoutOutput((await getPlanRuns()).map(withoutParts))).toEqual(
      withoutOutput(runs)
    );
  });

  it("reads every stage agent run back as observability.ts serves it", async () => {
    for (const run of execution.listPlanRuns()) {
      const served = await getPlanRunAgentRuns(run.id);
      const expected = observability.listPlanRunAgentRuns(run.id);
      // Usage included: the proposed status.usage is what the UI folded.
      expect(served.map(comparable)).toEqual(expected.map(comparable));
      // The first application's agent runs carry the stage's messages.
      served.forEach((agentRun) => {
        const stageRun = execution
          .getRunWithMessages(run.id)
          .stageRuns.find(
            (candidate) => candidate.stageId === agentRun.stageId
          );
        const first = run.applications[0]?.id;
        expect(agentRun.liveMessages).toEqual(
          agentRun.application?.id === first ? stageRun?.messages : undefined
        );
      });
    }
  });

  it("reads every plan back as the catalog presents it", async () => {
    const plans = catalog.listPlans();
    expect(await getMigrationPlans({ runCounts: true })).toEqual(
      plans.map((plan) => expect.objectContaining(plan))
    );
    for (const { runCount, ...plan } of plans) {
      expect(await getMigrationPlanById(plan.id)).toEqual(
        expect.objectContaining(plan)
      );
      // One plan's run count is its runs (useFetchMigrationPlanById).
      expect(await getPlanRuns(plan.id)).toHaveLength(runCount ?? -1);
    }
  });
});

describe("agent test runs as AgentRuns", () => {
  it("reads every test run back as the catalog holds it", async () => {
    // A run with a pod is read from its AgentRun, created before its
    // sandbox started: its creation time and, once it ended, the verdict on
    // what it pushed are the resource's alone.
    const read = async (agentId?: string) =>
      (await getAgentTestRuns(agentId)).map(
        ({ createdAt, verification: _verdict, ...run }) => {
          if (createdAt != null && run.startedAt != null) {
            expect(Date.parse(createdAt)).toBeLessThan(
              Date.parse(run.startedAt)
            );
          }
          return run;
        }
      );
    const all = catalog.listAgentTestRuns();
    expect(all.length).toBeGreaterThan(0);
    expect(await read()).toEqual(all);
    for (const agentId of new Set(all.map((run) => run.agent.id))) {
      expect(await read(agentId)).toEqual(catalog.listAgentTestRuns(agentId));
    }
  });

  it("starts a test run named by the client, numbered after the others", async () => {
    const count = catalog.listAgentTestRuns().length;
    const { status, data } = await axios.post<ProposedAgentRun>(H.agentRuns, {
      metadata: {
        name: "java-migrator-test-1",
        labels: { "konveyor.io/application": "5" },
      },
      spec: {
        agentRef: "2",
        instructions: "Apply the conversion patterns.",
        env: [{ name: "APP_ID", value: "5" }],
        skillCards: [{ ref: "16" }],
      },
    });
    expect(status).toBe(201);
    expect(data.metadata.name).toBe("java-migrator-test-1");
    expect(data.spec.agentRef).toBe("2");
    expect(data.spec.skillCards).toEqual([{ ref: "16" }]);
    expect(data.status?.displayName).toBe(`Test run #${count + 1}`);
    expect(catalog.getAgentTestRun("java-migrator-test-1")?.task).toBe(
      "Apply the conversion patterns."
    );
  });

  it("refuses malformed skill cards and a run without an application with a 400", async () => {
    const post = (spec: object, labels = { "konveyor.io/application": "5" }) =>
      statusOf(
        axios.post(H.agentRuns, {
          metadata: { name: "bad-run", labels },
          spec: { agentRef: "2", instructions: "Go.", ...spec },
        })
      );
    expect(await post({ skillCards: "16" })).toBe(400);
    expect(await post({ skillCards: [{ id: "16" }] })).toBe(400);
    expect(await post({}, {} as never)).toBe(400);
    expect(catalog.getAgentTestRun("bad-run")).toBeUndefined();
  });

  it("deletes a test run and leaves a stage AgentRun as it is", async () => {
    const [testRun] = catalog.listAgentTestRuns();
    setMockWorld({ scenario: "completed", stage: 1 });
    const [stageRun] = observability.listStageAgentRunResources();
    expect(await statusOf(axios.delete(`${H.agentRuns}/${testRun.id}`))).toBe(
      204
    );
    expect(catalog.getAgentTestRun(testRun.id)).toBeUndefined();
    const name = stageRun.metadata.name ?? "";
    expect(await statusOf(axios.delete(`${H.agentRuns}/${name}`))).toBe(204);
    expect(await statusOf(axios.get(`${H.agentRuns}/${name}`))).toBe(200);
  });
});

describe("Hub semantics of the execution routes", () => {
  it("serves a stage AgentRun exactly as observability.ts builds it", async () => {
    setMockWorld({ scenario: "completed", stage: 1 });
    const name = observability.listPlanRunAgentRuns("1")[0].name;
    const { data } = await axios.get<Crd.AgentRun>(`${H.agentRuns}/${name}`);
    expect(JSON.stringify(data)).toBe(
      JSON.stringify(observability.getAgentRunResource(name))
    );
  });

  it("lists test runs, then every stage AgentRun, with their type", async () => {
    setMockWorld({ scenario: "completed", stage: 1 });
    const { data } = await axios.get<ProposedAgentRun[]>(H.agentRuns);
    const names = data.map((run) => run.metadata.name);
    expect(names).toEqual([
      ...catalog.listAgentTestRuns().map((run) => run.id),
      ...observability
        .listStageAgentRunResources()
        .map((run) => run.metadata.name),
    ]);
    expect(data.every((run) => run.kind === "AgentRun")).toBe(true);
  });

  it("lists only Konveyor-managed workflows, labelled with the plan id as name", async () => {
    const { data } = await axios.get<ProposedWorkflow[]>(
      `${H.workflows}?filter=managed:true`
    );
    expect(data.map((workflow) => workflow.metadata.name)).toEqual(
      catalog.listPlans().map((plan) => plan.id)
    );
    const unmanaged = await axios.get<ProposedWorkflow[]>(
      `${H.workflows}?filter=managed:false`
    );
    expect(unmanaged.data).toEqual([]);
    const one = await axios.get<ProposedWorkflow>(`${H.workflows}/1`);
    expect(one.data).not.toHaveProperty("kind");
    expect(one.data.metadata.name).toBe("1");
  });

  it("creates a workflow named by the client, replaces its spec and deletes a used one as the Hub does", async () => {
    const created = await axios.post<ProposedWorkflow>(H.workflows, {
      metadata: { name: "lift-and-shift-copy" },
      spec: {
        displayName: "Lift and shift copy",
        stages: [
          {
            name: "migrate",
            displayName: "Migrate",
            agentRef: "2",
            instructions: "Migrate it.",
          },
        ],
      },
    });
    expect(created.status).toBe(201);
    expect(created.data.metadata.labels?.["konveyor.io/managed"]).toBe("true");
    const plan = catalog.getPlan("lift-and-shift-copy");
    expect(plan.name).toBe("Lift and shift copy");
    expect(plan.stages.map((stage) => stage.name)).toEqual(["Migrate"]);

    const put = await axios.put(`${H.workflows}/lift-and-shift-copy`, {
      spec: {
        displayName: "Lift and shift, edited",
        stages: [
          {
            name: plan.stages[0].id,
            displayName: "Migrate",
            agentRef: "2",
            execution: { mode: "approve" },
          },
        ],
      },
    });
    expect(put.status).toBe(204);
    const edited = catalog.getPlan("lift-and-shift-copy");
    expect(edited.name).toBe("Lift and shift, edited");
    expect(edited.stages[0].requiresApproval).toBe(true);
    expect(edited.stages[0].instructions).toBe("");

    // Plan 1 has runs and target profile 11 uses it. The Hub has no in-use
    // protection: the delete succeeds and the references stay.
    setMockWorld({ scenario: "completed", stage: 1 });
    const runs = execution.runsUsingPlan("1").length;
    expect(runs).toBeGreaterThan(0);
    expect(await statusOf(axios.delete(`${H.workflows}/1`))).toBe(204);
    expect(await statusOf(axios.get(`${H.workflows}/1`))).toBe(404);
    expect(execution.runsUsingPlan("1")).toHaveLength(runs);
    expect(db.targetProfilePlans[11]).toBe("1");
    expect(
      await statusOf(axios.delete(`${H.workflows}/lift-and-shift-copy`))
    ).toBe(204);
    expect(
      await statusOf(axios.get(`${H.workflows}/lift-and-shift-copy`))
    ).toBe(404);
  });

  it("starts a plan run with its first workflow run and adds the next application to it", async () => {
    const post = (applicationId: number) =>
      axios.post<ProposedWorkflowRun>(H.workflowRuns, {
        metadata: {
          name: `batch-1-${applicationId}`,
          labels: {
            "konveyor.io/planrun": "batch-1",
            "konveyor.io/application": String(applicationId),
          },
        },
        spec: {
          workflowRef: "1",
          gateway: "claude-sonnet",
          env: [
            { name: "APP_ID", value: String(applicationId) },
            { name: "TARGET_BRANCH", value: "konveyor/migration" },
          ],
          targetProfile: null,
        },
      });
    const before = execution.listPlanRuns().length;
    const first = await post(1);
    expect(first.status).toBe(201);
    expect(first.data.metadata.name).toBe("batch-1-1");
    expect(first.data.spec.gateway).toBe("claude-sonnet");
    expect(first.data.status?.displayName).toBe(
      `Run #${before + 1}: Java EE to Quarkus`
    );
    expect((await post(2)).data.metadata.labels?.["konveyor.io/planrun"]).toBe(
      "batch-1"
    );
    const run = execution.getPlanRun("batch-1");
    expect(run.applications.map((application) => application.id)).toEqual([
      1, 2,
    ]);
    expect(run.targetBranch).toBe("konveyor/migration");
    expect(execution.listPlanRuns()).toHaveLength(before + 1);

    // Read back through the REST client as execution.ts has it.
    expect(withoutParts(await getPlanRunById("batch-1"))).toEqual(run);

    // One workflow run of an application per plan run; no PUT.
    expect(await statusOf(post(2))).toBe(500);
    expect(
      await statusOf(axios.put(`${H.workflowRuns}/batch-1-1`, { spec: {} }))
    ).not.toBe(204);

    // A delete takes the application out of the run; the last one ends it.
    await axios.delete(`${H.workflowRuns}/batch-1-2`);
    expect(
      execution.getPlanRun("batch-1").applications.map(({ id }) => id)
    ).toEqual([1]);
    await axios.delete(`${H.workflowRuns}/batch-1-1`);
    expect(execution.listPlanRuns()).toHaveLength(before);
  });

  it("refuses a workflow run of an unknown workflow with a 404, and one without an application with a 400", async () => {
    const post = (workflowRef: string, labels: Record<string, string>) =>
      statusOf(
        axios.post(H.workflowRuns, {
          metadata: { name: "batch-2-1", labels },
          spec: { workflowRef },
        })
      );
    expect(
      await post("9999", {
        "konveyor.io/planrun": "batch-2",
        "konveyor.io/application": "1",
      })
    ).toBe(404);
    expect(await post("1", { "konveyor.io/planrun": "batch-2" })).toBe(400);
    expect(
      await post("1", {
        "konveyor.io/planrun": "batch-2",
        "konveyor.io/application": "9999",
      })
    ).toBe(400);
    expect(() => execution.getPlanRun("batch-2")).toThrow();
    // `initial` hides the seeded workflows.
    setMockWorld({ scenario: "initial" });
    expect(
      await post("1", {
        "konveyor.io/planrun": "batch-2",
        "konveyor.io/application": "1",
      })
    ).toBe(404);
    expect(() => execution.getPlanRun("batch-2")).toThrow();
  });

  it("names seeded workflow runs after their plan run, one per application", async () => {
    setMockWorld({ scenario: "completed", stage: 1 });
    const { data } = await axios.get<ProposedWorkflowRun[]>(H.workflowRuns);
    const ofRun1 = data.filter(
      (run) => run.metadata.labels?.["konveyor.io/planrun"] === "1"
    );
    const { applications: runApplications } = execution.getPlanRun("1");
    expect(runApplications.length).toBeGreaterThan(1);
    expect(ofRun1.map((run) => run.metadata.name)).toEqual(
      runApplications.map(({ id }, index) =>
        index === 0 ? "run-1" : `run-1-app-${id}`
      )
    );
    expect(
      ofRun1.map((run) => run.metadata.labels?.["konveyor.io/application"])
    ).toEqual(runApplications.map(({ id }) => String(id)));
  });

  it("reports a waiting stage's decision only on the application that waits", async () => {
    setMockWorld({ scenario: "actionRequired", stage: 1 });
    const { data } = await axios.get<ProposedWorkflowRun[]>(H.workflowRuns);
    const waiting = data.filter((run) =>
      run.status?.stages?.some((stage) => stage.awaitingDecision != null)
    );
    expect(waiting.length).toBeGreaterThan(0);
    for (const run of waiting) {
      const runId = run.metadata.labels?.["konveyor.io/planrun"] ?? "";
      const domain = execution.getPlanRun(runId);
      expect(run.metadata.labels?.["konveyor.io/application"]).toBe(
        String(domain.applications[0].id)
      );
      expect(run.status?.phase).toBe("Running");
    }
  });
});

describe("the proposed fields", () => {
  beforeEach(() => {
    server.resetHandlers();
    serve(false);
    setMockWorld({ scenario: "completed", stage: 1 });
  });

  it("are not served without the proposed contract", async () => {
    const workflow = (await axios.get<ProposedWorkflow>(`${H.workflows}/1`))
      .data;
    expect(workflow.spec).not.toHaveProperty("displayName");
    expect(workflow.spec).not.toHaveProperty("description");
    expect(workflow.spec.stages[0]).not.toHaveProperty("displayName");

    const runs = (await axios.get<ProposedWorkflowRun[]>(H.workflowRuns)).data;
    for (const run of runs) {
      expect(run.status).not.toHaveProperty("displayName");
      expect(run.status).not.toHaveProperty("skills");
      expect(run.spec).not.toHaveProperty("targetProfile");
      for (const stage of run.status?.stages ?? []) {
        expect(stage).not.toHaveProperty("startTime");
        expect(stage).not.toHaveProperty("commits");
        expect(stage).not.toHaveProperty("sessionMessages");
      }
    }

    const agentRuns = (await axios.get<ProposedAgentRun[]>(H.agentRuns)).data;
    for (const run of agentRuns) {
      expect(run.status).not.toHaveProperty("displayName");
      expect(run.status).not.toHaveProperty("usage");
      expect(run.spec).not.toHaveProperty("skillCards");
    }
    const stageRun = (
      await axios.get<ProposedAgentRun>(`${H.agentRuns}/run-1-prepare-proposal`)
    ).data;
    expect(stageRun.status).not.toHaveProperty("usage");
  });

  it("are refused in a write without the proposed contract", async () => {
    expect(
      await statusOf(
        axios.post(H.workflows, {
          metadata: { name: "described" },
          spec: {
            displayName: "Described",
            stages: [{ name: "migrate", agentRef: "2" }],
          },
        })
      )
    ).toBe(400);
  });

  it.each([
    ["displayName", { displayName: "Migrate" }],
    ["skills", { skills: { exclude: [{ ref: "15" }] } }],
  ])(
    "are refused in a workflow stage without the proposed contract (%s)",
    async (field, proposed) => {
      const write = (stage: object) =>
        axios.put(`${H.workflows}/1`, {
          spec: { stages: [{ name: "migrate", agentRef: "2", ...stage }] },
        });
      const refused = await write(proposed).catch((error) => error.response);
      expect(refused.status).toBe(400);
      expect(refused.data.error).toBe(`json: unknown field "${field}"`);
      expect(await statusOf(write({ Instructions: "Migrate it." }))).toBe(204);
      expect(catalog.getPlan("1").stages[0].instructions).toBe("Migrate it.");
    }
  );

  it("refuses an unknown field in a workflow stage", async () => {
    server.resetHandlers();
    serve(true);
    const refused = await axios
      .put(`${H.workflows}/1`, {
        spec: { stages: [{ name: "migrate", agentRef: "2", colour: "red" }] },
      })
      .catch((error) => error.response);
    expect(refused.status).toBe(400);
    expect(refused.data.error).toBe('json: unknown field "colour"');
  });
});

describe("spec fields the catalog does not hold", () => {
  it("serve what the last write sent, so a write that leaves one out loses it", async () => {
    const read = async () =>
      (await axios.get<ProposedWorkflow>(`${H.workflows}/2`)).data.spec;
    const { guide: _guide, params: _params, ...seeded } = await read();
    const params = [{ name: "target", type: "string" }];
    await axios.put(`${H.workflows}/2`, {
      spec: { ...seeded, guide: "Keep the API.", params },
    });
    expect(await read()).toMatchObject({ guide: "Keep the API.", params });

    await axios.put(`${H.workflows}/2`, { spec: seeded });
    const replaced = await read();
    expect(replaced).not.toHaveProperty("guide");
    expect(replaced).not.toHaveProperty("params");
  });
});
