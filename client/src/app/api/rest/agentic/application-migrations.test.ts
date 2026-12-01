import { rest } from "msw";

import {
  PartialStartError,
  StartRefusedError,
  agenticErrorReason,
} from "@app/agentic";
import type { ProposedWorkflowRun } from "@app/api/agentic/proposed";
import {
  withCapabilities,
  withoutCapabilities,
} from "@app/test-config/capabilities";
import { server } from "@mocks/server";

import { hubReply, serveHub, writesOf } from "./__fixtures__/hub-server";
import {
  Translate,
  getApplicationMigrations,
  resolveApplicationMigrationRequest,
  startApplicationMigrations,
} from "./application-migrations";

const HUB = "/hub/agentic";

/** Keys and values, so a test sees which message was chosen. */
const t: Translate = (key, values) =>
  values != null ? `${key} ${JSON.stringify(values)}` : key;

const path = (
  profileId: number,
  workflow: string,
  applicationIds: number[]
) => ({
  archetype: { id: 2, name: "Java EE" },
  targetProfile: { id: profileId, name: `Profile ${profileId}` },
  workflow,
  applications: applicationIds.map((id) => ({ id, name: `App ${id}` })),
});

const run = (
  name: string,
  applicationId: number,
  startTime: string,
  awaiting: boolean
): ProposedWorkflowRun => ({
  metadata: {
    name,
    labels: {
      "konveyor.io/application": String(applicationId),
      "konveyor.io/planrun": name.replace(/-\d+$/, ""),
    },
  },
  spec: { workflowRef: "to-quarkus" },
  status: {
    phase: "Running",
    startTime,
    stages: [
      {
        name: "migrate",
        phase: "Running",
        ...(awaiting ? { awaitingDecision: { since: startTime } } : {}),
      },
    ],
  },
});

const routes = {
  [`GET ${HUB}/migrationpaths`]: [
    path(3, "to-quarkus", [1, 2]),
    path(4, "to-jakarta", [2]),
  ],
  [`GET ${HUB}/workflowruns`]: [
    run("old-1", 1, "2026-11-01T09:00:00Z", true),
    run("new-1", 1, "2026-11-02T09:00:00Z", true),
  ],
  [`GET ${HUB}/workflows`]: [
    {
      metadata: { name: "to-quarkus" },
      spec: { stages: [{ name: "migrate", agentRef: "migrator" }] },
    },
  ],
  [`GET ${HUB}/agents`]: [
    {
      metadata: { name: "migrator" },
      spec: { image: "i", prompt: "", gateways: [{ ref: "claude" }] },
    },
  ],
  "GET /hub/applications": [
    { id: 1, name: "Inventory", repository: { url: "https://git/inv" } },
    { id: 2, name: "Billing" },
  ],
};

const start = {
  applicationIds: [1, 2],
  planSelection: "recommended" as const,
  targetBranch: "konveyor/migration-1",
  modelId: "claude",
  targetProfiles: [{ application: { id: 2 }, targetProfile: { id: 4 } }],
  excludedSkills: [{ plan: { id: "to-jakarta" }, skills: [{ id: "ejb" }] }],
};

describe("Application migrations on the Hub", () => {
  it("reads the Hub's aggregates while it serves them", async () => {
    const aggregate = {
      application: { id: 1, name: "Inventory" },
      configured: true,
      preflight: "ready",
      intervention: "none",
      stages: [],
    };
    const requests = serveHub({
      [`GET ${HUB}/applicationmigrations`]: [aggregate],
    });
    expect(await getApplicationMigrations([1, 2], t)).toEqual({
      1: {
        configured: true,
        preflight: "ready",
        intervention: "none",
        stages: [],
      },
    });
    expect(requests.map(({ path, query }) => `${path}${query}`)).toEqual([
      `${HUB}/applicationmigrations?application=1,2`,
    ]);
  });

  it("composes the views otherwise, each with a preflight", async () => {
    withCapabilities({ applicationMigrations: false });
    serveHub(routes);
    const views = await getApplicationMigrations([1, 2], t);
    expect(views[1]).toMatchObject({
      planRun: { id: "new" },
      runPhase: "AwaitingApproval",
      preflight: "blocked",
      preflightReason: "agentic.execution.preflightReason.inProgress",
    });
    expect(views[2]).toMatchObject({
      configured: true,
      preflight: "blocked",
      preflightReason: "agentic.execution.preflightReason.noRepository",
    });
  });

  it("says why an application's latest run waits to start", async () => {
    withCapabilities({ applicationMigrations: false });
    const message = 'AgentWorkflow "to-quarkus" is not Ready';
    serveHub({
      ...routes,
      [`GET ${HUB}/workflowruns`]: [
        {
          metadata: {
            name: "w-1",
            labels: {
              "konveyor.io/application": "1",
              "konveyor.io/planrun": "w",
            },
          },
          spec: { workflowRef: "to-quarkus" },
          status: {
            conditions: [
              {
                type: "Ready",
                status: "False",
                reason: "WorkflowNotReady",
                message,
              },
            ],
          },
        },
      ],
    });
    const views = await getApplicationMigrations([1], t);
    expect(views[1]).toMatchObject({
      preflight: "blocked",
      preflightReason: `agentic.execution.preflightReason.inProgressWaiting ${JSON.stringify({ reason: message })}`,
    });
  });

  it("blocks an application whose repository is not Git", async () => {
    withCapabilities({ applicationMigrations: false });
    serveHub({
      ...routes,
      [`GET ${HUB}/workflowruns`]: [],
      "GET /hub/applications": [
        {
          id: 1,
          name: "Inventory",
          repository: { kind: "subversion", url: "https://svn/inv" },
        },
      ],
    });
    const views = await getApplicationMigrations([1], t);
    expect(views[1]).toMatchObject({
      preflight: "blocked",
      preflightReason:
        "agentic.execution.preflightReason.unsupportedRepository",
    });
  });

  it("blocks an application with no source credential, from the Hub's identities", async () => {
    withCapabilities({ applicationMigrations: false });
    const applications = [
      {
        id: 1,
        name: "Inventory",
        repository: { url: "https://git/inv" },
        identities: [],
      },
      {
        id: 2,
        name: "Billing",
        repository: { url: "https://git/billing" },
        identities: [{ id: 7, name: "billing-git", role: "source" }],
      },
    ];
    const noCredential = {
      preflight: "blocked",
      preflightReason: "agentic.execution.preflightReason.noCredential",
    };
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/workflowruns`]: [],
      "GET /hub/applications": applications,
      "GET /hub/identities": [{ id: 8, name: "unlinked", kind: "source" }],
    });
    const views = await getApplicationMigrations([1, 2], t);
    expect(views[1]).toMatchObject(noCredential);
    expect(views[2]).toMatchObject({ preflight: "ready" });
    expect(requests.map(({ path }) => path)).toContain("/hub/identities");

    serveHub({
      ...routes,
      [`GET ${HUB}/workflowruns`]: [],
      "GET /hub/applications": applications,
      "GET /hub/identities": [
        { id: 8, name: "org-default", kind: "source", default: true },
      ],
    });
    expect((await getApplicationMigrations([1], t))[1]).toMatchObject({
      preflight: "ready",
    });

    // Identities the user cannot read: a missing credential is not known.
    serveHub({
      ...routes,
      [`GET ${HUB}/workflowruns`]: [],
      "GET /hub/applications": applications,
      "GET /hub/identities": hubReply(403, { error: "forbidden" }),
    });
    expect((await getApplicationMigrations([1], t))[1]).toMatchObject({
      preflight: "ready",
    });
  });

  it("composes without the migration paths while target profile plans are off", async () => {
    withCapabilities({
      applicationMigrations: false,
      targetProfilePlans: false,
    });
    const requests = serveHub(routes);
    const views = await getApplicationMigrations([2], t);
    expect(views[2]).toMatchObject({ configured: true, preflight: "blocked" });
    expect(requests.map(({ path }) => path)).not.toContain(
      `${HUB}/migrationpaths`
    );
  });

  it("starts one workflow run per application, one batch per plan", async () => {
    const requests = serveHub(routes);
    const response = await startApplicationMigrations(start, t);
    const posts = requests.filter(({ method }) => method === "POST");
    expect(posts.map(({ path }) => path)).toEqual([
      `${HUB}/workflowruns`,
      `${HUB}/workflowruns`,
    ]);
    const [quarkus, jakarta] = posts.map(
      ({ body }) =>
        body as {
          metadata: { name: string; labels: Record<string, string> };
          spec: Record<string, unknown>;
        }
    );
    expect(quarkus.metadata.labels["konveyor.io/planrun"]).toMatch(
      /^to-quarkus-/
    );
    expect(quarkus.metadata.name).toBe(
      `${quarkus.metadata.labels["konveyor.io/planrun"]}-1`
    );
    expect(quarkus.spec).toEqual({
      workflowRef: "to-quarkus",
      gateway: "claude",
      env: [
        { name: "APP_ID", value: "1" },
        { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
      ],
      targetProfile: { id: 3 },
      archetype: { id: 2 },
    });
    expect(jakarta.spec).toMatchObject({
      workflowRef: "to-jakarta",
      targetProfile: { id: 4 },
      skills: { exclude: [{ ref: "ejb" }] },
    });
    expect(response.planRuns.map(({ id }) => id)).toEqual([
      quarkus.metadata.labels["konveyor.io/planrun"],
      jakarta.metadata.labels["konveyor.io/planrun"],
    ]);
  });

  it("names a started plan run as the Hub names it", async () => {
    serveHub({
      ...routes,
      [`POST ${HUB}/workflowruns`]: hubReply(201, {
        metadata: { name: "x" },
        spec: { workflowRef: "to-quarkus" },
        status: { displayName: "Run #9" },
      }),
    });
    const { planRuns } = await startApplicationMigrations(
      { ...start, applicationIds: [1] },
      t
    );
    expect(planRuns[0].name).toBe("Run #9");
  });

  it("refuses a start before any write when an application needs a pick", async () => {
    const requests = serveHub(routes);
    await expect(
      startApplicationMigrations({ ...start, targetProfiles: [] }, t)
    ).rejects.toThrow(
      'agentic.execution.startRefused.needsPick {"name":"Billing"}'
    );
    expect(writesOf(requests)).toEqual([]);
  });

  it("refuses a start without a Model before any write when a stage Agent has none", async () => {
    withoutCapabilities();
    const routesWithoutModel = {
      ...routes,
      [`GET ${HUB}/agents`]: [
        { metadata: { name: "migrator" }, spec: { image: "i", prompt: "" } },
      ],
    };
    const requests = serveHub(routesWithoutModel);
    const one = {
      applicationIds: [1],
      planSelection: "single" as const,
      planId: "to-quarkus",
      targetBranch: "konveyor/migration-1",
    };
    const refusal = await startApplicationMigrations(one, t).catch(
      (error) => error
    );
    expect(refusal).toBeInstanceOf(StartRefusedError);
    expect(refusal).toMatchObject({
      message: 'agentic.execution.preflightReason.noModel {"agent":"migrator"}',
      refusal: {
        kind: "noModel",
        planId: "to-quarkus",
        agent: { id: "migrator", name: "migrator" },
      },
    });
    expect(writesOf(requests)).toEqual([]);

    // A Model set on the run is what the stage runs on.
    const started = serveHub(routesWithoutModel);
    await startApplicationMigrations({ ...one, modelId: "claude" }, t);
    expect(writesOf(started)).toEqual([`POST ${HUB}/workflowruns`]);
  });

  it("refuses a start before any write when a stage Agent has several Models or a required parameter", async () => {
    withoutCapabilities();
    const withAgent = (agent: object) => ({
      ...routes,
      [`GET ${HUB}/agents`]: [agent],
    });
    const one = {
      applicationIds: [1],
      planSelection: "single" as const,
      planId: "to-quarkus",
      targetBranch: "konveyor/migration-1",
    };
    const severalModels = {
      metadata: { name: "migrator" },
      spec: { image: "i", gateways: [{ ref: "claude" }, { ref: "gpt" }] },
    };
    let requests = serveHub(withAgent(severalModels));
    await expect(startApplicationMigrations(one, t)).rejects.toMatchObject({
      message:
        'agentic.execution.preflightReason.severalModels {"agent":"migrator","models":"claude, gpt"}',
      refusal: {
        kind: "severalModels",
        planId: "to-quarkus",
        agent: { id: "migrator", name: "migrator" },
        models: ["claude", "gpt"],
      },
    });
    expect(writesOf(requests)).toEqual([]);
    // A Model set on the run is what every stage runs on.
    requests = serveHub(withAgent(severalModels));
    await startApplicationMigrations({ ...one, modelId: "claude" }, t);
    expect(writesOf(requests)).toEqual([`POST ${HUB}/workflowruns`]);

    const requiredParameter = {
      metadata: { name: "migrator" },
      spec: {
        image: "i",
        gateways: [{ ref: "claude" }],
        params: [{ name: "target_version", required: true }],
      },
    };
    requests = serveHub(withAgent(requiredParameter));
    await expect(startApplicationMigrations(one, t)).rejects.toMatchObject({
      message:
        'agentic.execution.preflightReason.missingParameter {"agent":"migrator","parameter":"target_version"}',
      refusal: { kind: "missingParameter", parameter: "target_version" },
    });
    expect(writesOf(requests)).toEqual([]);
    // A value set on the run is what the stage gets.
    requests = serveHub(withAgent(requiredParameter));
    await startApplicationMigrations(
      { ...one, params: { target_version: "3.3" } },
      t
    );
    expect(writesOf(requests)).toEqual([`POST ${HUB}/workflowruns`]);
  });

  it("starts the other applications when one is refused, and says which", async () => {
    withCapabilities({ targetProfilePlans: false });
    serveHub({
      ...routes,
      "GET /hub/applications": [
        { id: 1, name: "Inventory" },
        { id: 2, name: "Billing" },
        { id: 3, name: "Orders" },
      ],
    });
    const posted: string[] = [];
    server.use(
      rest.post("*/hub/agentic/workflowruns", async (req, res, ctx) => {
        const body = await req.json();
        const app = body.spec.env.find(
          ({ name }: { name: string }) => name === "APP_ID"
        ).value;
        posted.push(app);
        return app === "2"
          ? res(ctx.status(500), ctx.json({ error: "quota exceeded" }))
          : res(ctx.status(201), ctx.json(body));
      })
    );
    const three = {
      applicationIds: [1, 2, 3],
      planSelection: "single" as const,
      planId: "to-quarkus",
      targetBranch: "konveyor/migration-1",
      modelId: "claude",
    };
    const failure = await startApplicationMigrations(three, t).catch(
      (error) => error
    );
    expect(posted).toEqual(["1", "2", "3"]);
    expect(failure).toBeInstanceOf(PartialStartError);
    expect(failure.created).toEqual([
      {
        planRunId: expect.stringMatching(/^to-quarkus-/),
        planId: "to-quarkus",
        applicationIds: [1, 3],
      },
    ]);
    expect(failure.notStarted).toEqual([
      { applicationId: 2, reason: "quota exceeded" },
    ]);
    expect(failure.message).toBe(
      `agentic.execution.partialStart ${JSON.stringify({
        started: "Inventory, Orders",
        notStarted: `agentic.execution.applicationWithReason ${JSON.stringify({
          name: "Billing",
          reason: "quota exceeded",
        })}`,
      })}`
    );
  });

  it("rejects with the server's answer when no application started", async () => {
    withCapabilities({ targetProfilePlans: false });
    serveHub({
      ...routes,
      [`POST ${HUB}/workflowruns`]: hubReply(403, { error: "forbidden" }),
    });
    const failure = await startApplicationMigrations(
      {
        applicationIds: [1, 2],
        planSelection: "single",
        planId: "to-quarkus",
        targetBranch: "konveyor/migration-1",
        modelId: "claude",
      },
      t
    ).catch((error) => error);
    expect(failure).not.toBeInstanceOf(PartialStartError);
    expect(agenticErrorReason(failure)).toBe("Forbidden");
  });

  it("decides on the application's latest workflow run that awaits", async () => {
    const requests = serveHub(routes);
    await resolveApplicationMigrationRequest(
      { applicationId: 1, decision: "reject" },
      t
    );
    expect(
      requests
        .filter(({ method }) => method === "POST")
        .map(({ path, body }) => [path, body])
    ).toEqual([
      [
        `${HUB}/workflowruns/new-1/stages/migrate/decision`,
        { decision: "reject" },
      ],
    ]);
    await expect(
      resolveApplicationMigrationRequest(
        { applicationId: 2, decision: "approve" },
        t
      )
    ).rejects.toThrow("agentic.execution.noDecisionPending");
  });
});
