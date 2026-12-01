import type { AgentRun } from "@app/api/agentic/contract";
import type {
  ProposedWorkflowRun,
  ProposedWorkflowRunStageStatus,
} from "@app/api/agentic/proposed";
import { withCapabilities } from "@app/test-config/capabilities";

import { hubReply, serveHub, writesOf } from "./__fixtures__/hub-server";
import { getPlanRunAgentRuns } from "./agent-run-observability";
import type { Translate } from "./application-migrations";
import {
  approveStageRun,
  deletePlanRun,
  getPlanRunById,
  getPlanRuns,
} from "./plan-runs";

const HUB = "/hub/agentic";

/** Keys and values, so a test sees which message was chosen. */
const t: Translate = (key, values) =>
  values != null ? `${key} ${JSON.stringify(values)}` : key;

const workflowRun = (
  name: string,
  applicationId: number,
  workflowRef: string,
  batch: string | undefined,
  stages: ProposedWorkflowRunStageStatus[] = []
): ProposedWorkflowRun => ({
  metadata: {
    name,
    creationTimestamp: "2026-11-02T09:00:00Z",
    labels: {
      "konveyor.io/application": String(applicationId),
      ...(batch != null ? { "konveyor.io/planrun": batch } : {}),
    },
  },
  spec: {
    workflowRef,
    env: [
      { name: "APP_ID", value: String(applicationId) },
      { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
    ],
  },
  status: { phase: "Running", stages },
});

const awaiting: ProposedWorkflowRunStageStatus = {
  name: "migrate",
  phase: "Running",
  agentRef: "migration-agent",
  execution: { mode: "approve" },
  awaitingDecision: { since: "2026-11-02T09:10:00Z" },
};

const stageAgentRun = (name: string, applicationId: number): AgentRun => ({
  metadata: {
    name,
    labels: {
      "konveyor.io/agentworkflowrun": name.replace(/-migrate$/, ""),
      "konveyor.io/stage": "migrate",
      "konveyor.io/application": String(applicationId),
    },
  },
  spec: { agentRef: "migration-agent", gateway: "claude" },
  status: { phase: "Running", startTime: "2026-11-02T09:01:00Z" },
});

const runs = [
  workflowRun("r-1", 1, "to-quarkus", "r", [
    { ...awaiting, agentRunName: "r-1-migrate" },
  ]),
  workflowRun("r-2", 2, "to-quarkus", "r", [
    { ...awaiting, agentRunName: "r-2-migrate", awaitingDecision: undefined },
  ]),
  workflowRun("s-3", 3, "to-jakarta", "s"),
  workflowRun("outside", 2, "to-jakarta", undefined),
];

const routes = {
  [`GET ${HUB}/workflowruns`]: runs,
  [`GET ${HUB}/workflows`]: [
    {
      metadata: {
        name: "to-quarkus",
        annotations: { "konveyor.io/display-name": "To Quarkus" },
      },
      spec: { stages: [] },
    },
  ],
  [`GET ${HUB}/agents`]: [],
  [`GET ${HUB}/gateways`]: [
    {
      metadata: { name: "claude" },
      spec: {
        provider: "anthropic",
        model: { name: "claude-sonnet-4-6", contextWindow: 200000 },
      },
    },
  ],
  "GET /hub/applications": [
    { id: 1, name: "Inventory" },
    { id: 2, name: "Billing" },
    { id: 3, name: "Portal" },
  ],
  [`GET ${HUB}/agentruns/r-1-migrate`]: stageAgentRun("r-1-migrate", 1),
  [`GET ${HUB}/agentruns/r-2-migrate`]: stageAgentRun("r-2-migrate", 2),
};

describe("Plan runs on the Hub", () => {
  it("lists batches, of a plan and of an application", async () => {
    serveHub(routes);
    expect((await getPlanRuns()).map(({ id }) => id)).toEqual([
      "r",
      "s",
      "outside",
    ]);
    expect((await getPlanRuns("to-jakarta")).map(({ id }) => id)).toEqual([
      "s",
      "outside",
    ]);
    const [batch, outside] = await getPlanRuns(undefined, { applicationId: 2 });
    expect(batch).toMatchObject({
      id: "r",
      planName: "To Quarkus",
      applications: [
        { id: 1, name: "Inventory" },
        { id: 2, name: "Billing" },
      ],
      status: "AwaitingApproval",
    });
    expect(outside.id).toBe("outside");
  });

  it("reads a list without the stage AgentRuns", async () => {
    const requests = serveHub(routes);
    await getPlanRuns();
    expect(
      requests.filter(({ path }) => path.startsWith(`${HUB}/agentruns`))
    ).toEqual([]);
  });

  it("reads one plan run without its stage AgentRuns", async () => {
    const requests = serveHub(routes);
    const run = await getPlanRunById("r");
    expect(run.stageRuns[0]).toMatchObject({
      stageId: "migrate",
      status: "AwaitingApproval",
    });
    // Read apart (getPlanRunAgentRuns), so the run shows without them.
    expect(
      requests.filter(({ path }) => path.startsWith(`${HUB}/agentruns`))
    ).toEqual([]);
  });

  it("answers 404 for a plan run no workflow run belongs to", async () => {
    serveHub(routes);
    await expect(getPlanRunById("missing")).rejects.toMatchObject({
      agenticReason: "NotFound",
    });
  });

  it("does not await approval while the stage decision is not read", async () => {
    withCapabilities({ stageApproval: false });
    serveHub(routes);
    expect((await getPlanRunById("r")).status).toBe("Running");
  });

  it("deletes every workflow run of a plan run that has not started", async () => {
    const requests = serveHub(routes);
    await expect(deletePlanRun("r", t)).resolves.toBeUndefined();
    expect(writesOf(requests)).toEqual([
      `DELETE ${HUB}/workflowruns/r-1`,
      `DELETE ${HUB}/workflowruns/r-2`,
    ]);
  });

  it("deletes no plan run once one of its runs has started", async () => {
    const [first, second] = runs;
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/workflowruns`]: [
        first,
        {
          ...second,
          status: { ...second.status, startTime: "2026-11-02T09:01:00Z" },
        },
      ],
    });
    await expect(deletePlanRun("r", t)).rejects.toThrow(
      "agentic.planRun.deleteStarted"
    );
    expect(writesOf(requests)).toEqual([]);
  });

  it("approves the stage on each workflow run of the batch that awaits it", async () => {
    const requests = serveHub(routes);
    await expect(
      approveStageRun({ runId: "r", stageId: "migrate" }, t)
    ).resolves.toBeUndefined();
    expect(writesOf(requests)).toEqual([
      `POST ${HUB}/workflowruns/r-1/stages/migrate/decision`,
    ]);
    expect(requests.find(({ method }) => method === "POST")?.body).toEqual({
      decision: "approve",
    });
  });

  it("approves no ended stage and says when nothing awaits", async () => {
    const ended = { ...awaiting, phase: "Succeeded" as const };
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/workflowruns`]: [
        workflowRun("r-1", 1, "to-quarkus", "r", [ended]),
        workflowRun("r-2", 2, "to-quarkus", "r", [
          { ...awaiting, awaitingDecision: undefined },
        ]),
      ],
    });
    await expect(
      approveStageRun({ runId: "r", stageId: "migrate" }, t)
    ).rejects.toThrow("agentic.execution.noStageDecisionPending");
    expect(writesOf(requests)).toEqual([]);
  });

  it("approves every application that awaits and names those it could not", async () => {
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/workflowruns`]: [
        workflowRun("r-1", 1, "to-quarkus", "r", [awaiting]),
        workflowRun("r-2", 2, "to-quarkus", "r", [awaiting]),
        workflowRun("r-3", 3, "to-quarkus", "r", [awaiting]),
      ],
      [`POST ${HUB}/workflowruns/r-2/stages/migrate/decision`]: hubReply(500, {
        error: "decision store unavailable",
      }),
    });
    await expect(
      approveStageRun({ runId: "r", stageId: "migrate" }, t)
    ).rejects.toThrow(
      `agentic.execution.partialApprove ${JSON.stringify({
        approved: "Inventory, Portal",
        notApproved: `agentic.execution.applicationWithReason ${JSON.stringify({
          name: "Billing",
          reason: "decision store unavailable",
        })}`,
      })}`
    );
    expect(writesOf(requests)).toEqual([
      `POST ${HUB}/workflowruns/r-1/stages/migrate/decision`,
      `POST ${HUB}/workflowruns/r-2/stages/migrate/decision`,
      `POST ${HUB}/workflowruns/r-3/stages/migrate/decision`,
    ]);
  });

  it("leaves out a stage agent run the Hub no longer has, and fails on any other error", async () => {
    // Unrouted: the Hub's 404.
    const { [`GET ${HUB}/agentruns/r-2-migrate`]: _gone, ...withoutOne } =
      routes;
    serveHub(withoutOne);
    const agentRuns = await getPlanRunAgentRuns("r");
    expect(agentRuns.map(({ name }) => name)).toContain("r-1-migrate");

    for (const status of [500, 403]) {
      serveHub({
        ...routes,
        [`GET ${HUB}/agentruns/r-2-migrate`]: hubReply(status, {
          error: "no",
        }),
      });
      await expect(getPlanRunAgentRuns("r")).rejects.toMatchObject({
        response: { status },
      });
    }
  });

  it("names each stage agent run with its application and Model", async () => {
    serveHub(routes);
    const agentRuns = await getPlanRunAgentRuns("r");
    expect(agentRuns).toEqual([
      expect.objectContaining({
        name: "r-1-migrate",
        runId: "r",
        stageId: "migrate",
        application: { id: 1, name: "Inventory" },
        phase: "AwaitingApproval",
      }),
      expect.objectContaining({
        name: "r-2-migrate",
        application: { id: 2, name: "Billing" },
        phase: "Running",
      }),
    ]);
  });
});
