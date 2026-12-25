import { HttpResponse, http } from "msw/http";

import { PartialStartError, StartPlanRunsRequest } from "@app/agentic";
import { START_LABEL } from "@app/agentic/adapters";
import type { ProposedWorkflowRun } from "@app/api/agentic/proposed";
import { withoutCapabilities } from "@app/test-config/capabilities";
import { englishT } from "@app/test-config/english-i18n";
import { server } from "@mocks/server";

import { hubReply, serveHub } from "./__fixtures__/hub-server";
import {
  getApplicationMigrations,
  startPlanRuns,
} from "./application-migrations";

const HUB = "/hub/agentic";
const START_ID = "20261208-120000-ab12";

const plan = (name: string, agentRef: string) => ({
  metadata: { name },
  spec: { stages: [{ name: "migrate", agentRef }] },
});

const routes = {
  [`GET ${HUB}/workflows`]: [
    plan("to-quarkus", "migrator"),
    plan("to-spring-boot", "migrator"),
    plan("to-jakarta", "modelless"),
  ],
  [`GET ${HUB}/agents`]: [
    {
      metadata: { name: "migrator" },
      spec: { image: "i", gateways: [{ ref: "claude" }] },
    },
    { metadata: { name: "modelless" }, spec: { image: "i" } },
  ],
  [`GET ${HUB}/workflowruns`]: [],
  "GET /hub/applications": [
    { id: 1, name: "Inventory", repository: { url: "https://git/inventory" } },
  ],
  "GET /hub/applications/1": { id: 1 },
  "GET /hub/applications/2": { id: 2 },
  "GET /hub/applications/3": { id: 3 },
};

describe("getApplicationMigrations", () => {
  it("reads the Hub's own views where it serves them", async () => {
    const view = { configured: true, intervention: "none", stages: [] };
    const requests = serveHub({
      [`GET ${HUB}/applicationmigrations`]: [
        { application: { id: 1, name: "Inventory" }, ...view },
      ],
    });
    expect(await getApplicationMigrations([1, 2], englishT)).toEqual({
      1: view,
    });
    expect(requests.map(({ query }) => query)).toEqual(["?application=1,2"]);
  });

  it.each([
    ["none", [], "blocked"],
    ["unreadable", hubReply(403, { error: "forbidden" }), "ready"],
  ])(
    "composes them with every capability off, credentials %s",
    async (_case, identities, preflight) => {
      withoutCapabilities();
      const requests = serveHub({
        ...routes,
        "GET /hub/identities": identities,
      });
      const views = await getApplicationMigrations([1], englishT);
      expect(views[1]).toMatchObject({ configured: true, preflight });
      expect(requests.map(({ path }) => path)).not.toContain(
        `${HUB}/migrationpaths`
      );
    }
  );
});

describe("startPlanRuns", () => {
  const runOf = (
    applicationId: number,
    overrides: Partial<StartPlanRunsRequest["runs"][number]> = {}
  ) => ({
    applicationId,
    planId: "to-quarkus",
    targetBranch: `konveyor/migration-${applicationId}`,
    ...overrides,
  });

  const start = (...runs: StartPlanRunsRequest["runs"]) =>
    startPlanRuns({ startId: START_ID, runs }, englishT);

  /** The error of a start that did not start every run. */
  const failedStart = async (...runs: StartPlanRunsRequest["runs"]) => {
    const error = await start(...runs).then(
      () => undefined,
      (reason: unknown) => reason
    );
    expect(error).toBeInstanceOf(PartialStartError);
    return error as PartialStartError;
  };

  const posted = (requests: ReturnType<typeof serveHub>) =>
    requests
      .filter(({ method }) => method === "POST")
      .map(({ body }) => body as ProposedWorkflowRun);

  it("sends each application its own plan, branch, target profile and exclusions", async () => {
    const requests = serveHub(routes);
    await start(
      runOf(1, { excludedSkills: [{ id: "ejb" }] }),
      runOf(2, {
        planId: "to-spring-boot",
        targetProfile: { id: 11 },
        archetype: { id: 4 },
      })
    );
    const [first, second] = posted(requests);
    expect(first).toEqual({
      metadata: {
        generateName: "to-quarkus-",
        labels: { [START_LABEL]: START_ID, "konveyor.io/application": "1" },
      },
      spec: {
        workflowRef: "to-quarkus",
        env: [
          { name: "APP_ID", value: "1" },
          { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
        ],
        skills: { exclude: [{ ref: "ejb" }] },
      },
    });
    expect(second.spec).toMatchObject({
      workflowRef: "to-spring-boot",
      env: [
        { name: "APP_ID", value: "2" },
        { name: "TARGET_BRANCH", value: "konveyor/migration-2" },
      ],
      targetProfile: { id: 11 },
      archetype: { id: 4 },
    });
    expect(second.spec).not.toHaveProperty("skills");
  });

  it("sends no target profile or exclusions with every capability off", async () => {
    withoutCapabilities();
    const requests = serveHub(routes);
    await start(
      runOf(1, {
        excludedSkills: [{ id: "ejb" }],
        targetProfile: { id: 11 },
        archetype: { id: 4 },
      })
    );
    expect(Object.keys(posted(requests)[0].spec).sort()).toEqual([
      "env",
      "workflowRef",
    ]);
  });

  it("tells a refused run from one that may have started", async () => {
    serveHub(routes);
    server.use(
      http.post(`*${HUB}/workflowruns`, async ({ request }) => {
        const body = (await request.json()) as ProposedWorkflowRun;
        switch (body.metadata.labels?.["konveyor.io/application"]) {
          case "1":
            return HttpResponse.json(
              { error: "quota exceeded" },
              { status: 500 }
            );
          case "2":
            return new HttpResponse(null, { status: 504 });
          default:
            return HttpResponse.json(
              { ...body, metadata: { ...body.metadata, name: "run-3" } },
              { status: 201 }
            );
        }
      })
    );
    const { created, notStarted } = await failedStart(
      runOf(1),
      runOf(2),
      runOf(3)
    );
    expect(created).toEqual([{ name: "run-3", applicationId: 3 }]);
    expect(notStarted).toEqual([
      { applicationId: 1, reason: "quota exceeded" },
      {
        applicationId: 2,
        reason: expect.any(String),
        isOutcomeUnknown: true,
      },
    ]);
  });

  it("starts nothing that would fail at once", async () => {
    const requests = serveHub(routes);
    const { created, notStarted } = await failedStart(
      runOf(1, { planId: "deleted" }),
      runOf(2, { planId: "to-jakarta" }),
      runOf(99),
      runOf(3)
    );
    expect(created.map(({ applicationId }) => applicationId)).toEqual([3]);
    expect(notStarted).toEqual([
      { applicationId: 1, reason: "Its migration plan was deleted." },
      {
        applicationId: 2,
        reason:
          "The agent modelless has no model. To run this plan, a Hub administrator has to give it one on the Agents page.",
      },
      {
        applicationId: 99,
        reason: "Application not found",
        isApplicationGone: true,
      },
    ]);
    expect(posted(requests)).toHaveLength(1);
  });

  it("leaves the check to the Hub when the plans cannot be read", async () => {
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/workflows`]: hubReply(500, { error: "database is locked" }),
    });
    await start(runOf(1));
    expect(posted(requests)).toHaveLength(1);
  });
});
