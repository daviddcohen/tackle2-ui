import { withCapabilities } from "@app/test-config/capabilities";

import { serveHub, writesOf } from "./__fixtures__/hub-server";
import { getAgentTestRuns, startAgentTestRun } from "./agent-test-runs";

const HUB = "/hub/agentic";

const testRun = {
  metadata: {
    name: "migration-agent-test-abc",
    creationTimestamp: "2026-11-02T09:00:00Z",
    labels: { "konveyor.io/application": "1" },
  },
  spec: { agentRef: "migration-agent", instructions: "Try it." },
  status: { phase: "Succeeded", displayName: "Smoke test" },
};

const stageRun = {
  metadata: {
    name: "r-1-migrate",
    labels: {
      "konveyor.io/agentworkflowrun": "r-1",
      "konveyor.io/application": "1",
    },
  },
  spec: { agentRef: "migration-agent" },
};

const routes = {
  [`GET ${HUB}/agentruns`]: [
    testRun,
    stageRun,
    { ...testRun, metadata: { name: "other" }, spec: { agentRef: "other" } },
  ],
  [`GET ${HUB}/agents`]: [
    {
      metadata: {
        name: "migration-agent",
        annotations: { "konveyor.io/display-name": "Migration agent" },
      },
      spec: { image: "i", prompt: "" },
    },
  ],
  [`GET ${HUB}/skills`]: [],
  "GET /hub/applications": [{ id: 1, name: "Inventory" }],
};

describe("Agent test runs on the Hub", () => {
  it("lists the AgentRuns no workflow run started, of one agent", async () => {
    serveHub(routes);
    expect(await getAgentTestRuns("migration-agent")).toEqual([
      {
        id: "migration-agent-test-abc",
        name: "Smoke test",
        agent: { id: "migration-agent", name: "Migration agent" },
        application: { id: 1, name: "Inventory" },
        task: "Try it.",
        phase: "Succeeded",
        startedAt: "2026-11-02T09:00:00Z",
      },
    ]);
    expect(await getAgentTestRuns()).toHaveLength(2);
  });

  it("creates an AgentRun named for the agent, with the added skills while they are on", async () => {
    const request = {
      agentId: "migration-agent",
      applicationId: 1,
      task: "Try it.",
      addedSkills: [{ id: "quarkus" }],
    };
    let requests = serveHub(routes);
    const run = await startAgentTestRun(request);
    expect(writesOf(requests)).toEqual([`POST ${HUB}/agentruns`]);
    const body = requests.find(({ method }) => method === "POST")?.body as {
      metadata: { name: string };
      spec: unknown;
    };
    expect(body.metadata.name).toMatch(/^migration-agent-test-[a-z0-9]+$/);
    expect(body.spec).toEqual({
      agentRef: "migration-agent",
      instructions: "Try it.",
      env: [{ name: "APP_ID", value: "1" }],
      skillCards: [{ ref: "quarkus" }],
    });
    expect(run).toMatchObject({
      id: body.metadata.name,
      name: body.metadata.name,
      agent: { id: "migration-agent", name: "Migration agent" },
      application: { id: 1, name: "Inventory" },
    });

    withCapabilities({ agentTestRunAddedSkills: false });
    requests = serveHub(routes);
    await startAgentTestRun(request);
    expect(
      requests.find(({ method }) => method === "POST")?.body
    ).not.toHaveProperty("spec.skillCards");
  });
});
