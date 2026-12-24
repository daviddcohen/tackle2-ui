import { START_LABEL } from "@app/agentic/adapters";
import type { ProposedWorkflowRun } from "@app/api/agentic/proposed";
import { withCapabilities } from "@app/test-config/capabilities";

import { hubReply, serveHub, writesOf } from "./__fixtures__/hub-server";
import type { Translate } from "./application-migrations";
import {
  cancelPlanRuns,
  decidePlanRuns,
  deletePlanRuns,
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
  startLabel: string | undefined
): ProposedWorkflowRun => ({
  metadata: {
    name,
    creationTimestamp: "2026-11-02T09:00:00Z",
    labels: {
      "konveyor.io/application": String(applicationId),
      ...(startLabel != null ? { [START_LABEL]: startLabel } : {}),
    },
  },
  spec: {
    workflowRef,
    env: [
      { name: "APP_ID", value: String(applicationId) },
      { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
    ],
  },
  status: { phase: "Running", stages: [] },
});

const START = "20261102-090000-ab12";

const runs = [
  workflowRun("to-quarkus-b4m9q", 1, "to-quarkus", START),
  workflowRun("to-quarkus-x7k2p", 2, "to-quarkus", START),
  workflowRun("to-jakarta-h2n5r", 3, "to-jakarta", "20261102-100000-cd34"),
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
  [`GET ${HUB}/gateways`]: [],
  "GET /hub/applications": [
    { id: 1, name: "Inventory" },
    { id: 2, name: "Billing" },
    { id: 3, name: "Portal" },
  ],
};

const decisionPath = (name: string, stageId = "migrate") =>
  `POST ${HUB}/workflowruns/${name}/stages/${stageId}/decision`;

describe("Plan runs on the Hub", () => {
  it("lists one plan run per workflow run, of a plan and of an application", async () => {
    serveHub(routes);
    expect((await getPlanRuns()).map(({ name }) => name)).toEqual([
      "to-quarkus-b4m9q",
      "to-quarkus-x7k2p",
      "to-jakarta-h2n5r",
      "outside",
    ]);
    expect(
      (await getPlanRuns({ planId: "to-jakarta" })).map(({ name }) => name)
    ).toEqual(["to-jakarta-h2n5r", "outside"]);
    const ofBilling = await getPlanRuns({ applicationId: 2 });
    expect(ofBilling.map(({ name }) => name)).toEqual([
      "to-quarkus-x7k2p",
      "outside",
    ]);
    expect(ofBilling[0]).toMatchObject({
      plan: { id: "to-quarkus", name: "To Quarkus" },
      application: { id: 2, name: "Billing" },
      status: "Running",
      startLabel: START,
    });
    // Both filters at once.
    expect(
      (await getPlanRuns({ planId: "to-jakarta", applicationId: 2 })).map(
        ({ name }) => name
      )
    ).toEqual(["outside"]);
  });

  it("decides each given stage, once per plan run", async () => {
    const requests = serveHub(routes);
    await expect(
      decidePlanRuns(
        {
          runs: [
            { name: "to-quarkus-b4m9q", stageId: "migrate" },
            { name: "to-jakarta-h2n5r", stageId: "verify" },
            { name: "to-quarkus-b4m9q", stageId: "migrate" },
          ],
          decision: "approve",
        },
        t
      )
    ).resolves.toEqual({
      decided: ["to-quarkus-b4m9q", "to-jakarta-h2n5r"],
      failed: [],
    });
    expect(writesOf(requests)).toEqual([
      decisionPath("to-quarkus-b4m9q"),
      decisionPath("to-jakarta-h2n5r", "verify"),
    ]);
    expect(
      requests.filter(({ method }) => method === "POST").map(({ body }) => body)
    ).toEqual([{ decision: "approve" }, { decision: "approve" }]);
  });

  it("rejects with the server's answer when no decision was taken", async () => {
    serveHub({
      ...routes,
      [decisionPath("to-quarkus-b4m9q")]: hubReply(409, {
        error: "already decided",
      }),
    });
    await expect(
      decidePlanRuns(
        {
          runs: [{ name: "to-quarkus-b4m9q", stageId: "migrate" }],
          decision: "approve",
        },
        t
      )
    ).rejects.toMatchObject({ response: { status: 409 } });
  });

  it("deletes every given plan run, once each, and says which it could not delete, and why", async () => {
    const requests = serveHub({
      ...routes,
      [`DELETE ${HUB}/workflowruns/r-2`]: hubReply(500, {
        error: "store unavailable",
      }),
      [`DELETE ${HUB}/workflowruns/r-3`]: hubReply(404, {
        error: "not found",
      }),
    });
    await expect(
      deletePlanRuns(["r-1", "r-2", "r-3", "r-1"], t)
    ).resolves.toEqual({
      deleted: ["r-1", "r-3"],
      failed: [{ name: "r-2", reason: "store unavailable" }],
    });
    expect(writesOf(requests)).toEqual([
      `DELETE ${HUB}/workflowruns/r-1`,
      `DELETE ${HUB}/workflowruns/r-2`,
      `DELETE ${HUB}/workflowruns/r-3`,
    ]);
  });

  it("cancels every given plan run, once each, and says which it could not cancel, and why", async () => {
    const requests = serveHub({
      ...routes,
      [`PUT ${HUB}/workflowruns/r-2/cancel`]: hubReply(500, {
        error: "store unavailable",
      }),
    });
    await expect(
      cancelPlanRuns(["r-1", "r-2", "r-3", "r-1"], t)
    ).resolves.toEqual({
      canceled: ["r-1", "r-3"],
      failed: [{ name: "r-2", reason: "store unavailable" }],
    });
    expect(writesOf(requests)).toEqual([
      `PUT ${HUB}/workflowruns/r-1/cancel`,
      `PUT ${HUB}/workflowruns/r-2/cancel`,
      `PUT ${HUB}/workflowruns/r-3/cancel`,
    ]);
  });

  it("refuses a cancel without runCancel, and sends nothing", async () => {
    withCapabilities({ runCancel: false });
    const requests = serveHub(routes);
    await expect(cancelPlanRuns(["r-1"], t)).rejects.toMatchObject({
      response: { status: 404 },
    });
    expect(writesOf(requests)).toEqual([]);
  });
});
