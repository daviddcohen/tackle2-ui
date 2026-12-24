import { withoutCapabilities } from "@app/test-config/capabilities";

import { type HubRequest, serveHub } from "./__fixtures__/hub-server";
import { getAgentTestRuns, startAgentTestRun } from "./agent-test-runs";

const HUB = "/hub/agentic";

const testRun = {
  metadata: {
    name: "migration-agent-test-abc",
    creationTimestamp: "2026-11-02T09:00:00Z",
    labels: { "konveyor.io/application": "1" },
  },
  spec: { agentRef: "migration-agent", instructions: "Try it." },
  status: { phase: "Succeeded" },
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

const postOf = (requests: HubRequest[]) =>
  requests.find(({ method }) => method === "POST")?.body as {
    metadata: { name: string };
    spec: { agentRef: string };
  };

describe("Agent test runs on the Hub", () => {
  it("lists one agent's runs, without those of a workflow run", async () => {
    serveHub(routes);
    expect(await getAgentTestRuns("migration-agent")).toEqual([
      {
        id: "migration-agent-test-abc",
        agent: { id: "migration-agent", name: "Migration agent" },
        application: { id: 1, name: "Inventory" },
        task: "Try it.",
        phase: "Succeeded",
        createdAt: "2026-11-02T09:00:00Z",
      },
    ]);
    expect(await getAgentTestRuns()).toHaveLength(2);
  });

  it("with every capability on, starts a run that has the added skills and pushes nothing", async () => {
    const requests = serveHub(routes);
    const run = await startAgentTestRun({
      agentId: "migration-agent",
      applicationId: 1,
      task: "Try it.",
      addedSkills: [{ id: "quarkus" }],
    });
    expect(postOf(requests).spec).toEqual({
      agentRef: "migration-agent",
      instructions: "Try it.",
      env: [
        { name: "APP_ID", value: "1" },
        { name: "HARNESS_PUSH", value: "off" },
      ],
      skillCards: [{ ref: "quarkus" }],
    });
    expect(run.id).toBe(postOf(requests).metadata.name);
  });

  it("cuts a long agent name, so the run's fits what Kubernetes allows", async () => {
    // The controller names the run's Service after it: 63 characters.
    const agentId = `migration-${"a".repeat(53)}`;
    const requests = serveHub(routes);
    await startAgentTestRun({ agentId, applicationId: 1, task: "Try it." });
    const { metadata, spec } = postOf(requests);
    expect(metadata.name).toMatch(/^migration-a{30}-test-[a-z0-9]+$/);
    expect(metadata.name.length).toBeLessThanOrEqual(63);
    expect(spec.agentRef).toBe(agentId);
  });

  it("with every capability off, sends no proposed field", async () => {
    withoutCapabilities();
    const requests = serveHub(routes);
    // The Hub decodes strictly: one proposed field and it refuses the run.
    await startAgentTestRun({
      agentId: "migration-agent",
      modelId: "anthropic",
      applicationId: 1,
      task: "Try it.",
      targetBranch: "konveyor/test",
      addedSkills: [{ id: "quarkus" }],
    });
    expect(postOf(requests)).toEqual({
      metadata: {
        name: expect.stringMatching(/^migration-agent-test-/),
        labels: { "konveyor.io/application": "1" },
      },
      spec: {
        agentRef: "migration-agent",
        gateway: "anthropic",
        instructions: "Try it.",
        env: [
          { name: "APP_ID", value: "1" },
          { name: "TARGET_BRANCH", value: "konveyor/test" },
        ],
      },
    });
  });
});
