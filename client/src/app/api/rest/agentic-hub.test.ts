import axios from "axios";

import type * as Crd from "@app/api/agentic/contract";

import * as prototypeApi from "./agentic";
import * as hubApi from "./agentic-hub";

jest.mock("axios");

const mockedAxios = jest.mocked(axios);

// Compile-time check: every function of the Hub module is a drop-in for the
// prototype function of the same name (same parameters, same resolved type).
const dropIn: Pick<typeof prototypeApi, keyof typeof hubApi> = hubApi;

const BASE = "/hub/agentic";

const workflowRun: Crd.AgentWorkflowRun = {
  metadata: {
    name: "ui-abc",
    labels: { "konveyor.io/application": "12" },
  },
  spec: { workflowRef: "java-ee-to-quarkus" },
  status: {
    phase: "Running",
    stages: [{ name: "plan", phase: "Running", agentRunName: "ui-abc-plan" }],
  },
};

const stageRun: Crd.AgentRun = {
  metadata: {
    name: "ui-abc-plan",
    labels: { "konveyor.io/agentworkflowrun": "ui-abc" },
  },
  spec: { agentRef: "migrate" },
  status: { phase: "Running", startTime: "2026-11-09T10:00:00Z" },
};

const testRun: Crd.AgentRun = {
  metadata: { name: "ui-test", labels: { "konveyor.io/application": "7" } },
  spec: { agentRef: "migrate", instructions: "Try it" },
};

const responses: Record<string, unknown> = {
  [`${BASE}/workflowruns`]: [
    workflowRun,
    { ...workflowRun, spec: { workflowRef: "other" } },
  ],
  [`${BASE}/workflowruns/ui-abc`]: workflowRun,
  [`${BASE}/agentruns`]: [stageRun, testRun],
  [`${BASE}/agentruns/ui-abc-plan`]: stageRun,
};

const bodyOf = (call: unknown[]) => call[1];

beforeEach(() => {
  jest.clearAllMocks();
  mockedAxios.get.mockImplementation((url: string) =>
    url in responses
      ? Promise.resolve({ data: responses[url] })
      : Promise.reject(new Error(`unexpected GET ${url}`))
  );
  mockedAxios.put.mockResolvedValue({ data: "" });
  mockedAxios.post.mockImplementation((url: string, body: unknown) =>
    Promise.resolve({
      data: {
        ...(typeof body === "object" ? body : {}),
        metadata: { name: url.endsWith("runs") ? "ui-new" : "created" },
      },
    })
  );
});

describe("Hub-backed agentic REST reference", () => {
  it("is a drop-in for the prototype functions it covers", () => {
    expect(Object.keys(dropIn).sort()).toEqual(Object.keys(hubApi).sort());
  });

  it("lists test runs without workflow stage runs", async () => {
    expect(await hubApi.getAgentTestRuns("migrate")).toEqual([
      expect.objectContaining({
        id: "ui-test",
        name: "ui-test",
        application: { id: 7, name: "#7" },
      }),
    ]);
  });

  it("refuses a test run with added skills instead of dropping them", async () => {
    await expect(
      hubApi.startAgentTestRun({
        agentId: "migrate",
        applicationId: 7,
        task: "Try it",
        addedSkills: [{ id: "spring-boot-3" }],
      })
    ).rejects.toThrow("no Hub backend");
    expect(mockedAxios.post).not.toHaveBeenCalled();
  });

  it("starts a test run when the added skills are empty", async () => {
    const run = await hubApi.startAgentTestRun({
      agentId: "migrate",
      applicationId: 7,
      task: "Try it",
      addedSkills: [],
    });
    expect(mockedAxios.post).toHaveBeenCalledWith(`${BASE}/agentruns`, {
      metadata: {
        generateName: "ui-",
        labels: { "konveyor.io/application": "7" },
      },
      spec: {
        agentRef: "migrate",
        instructions: "Try it",
        env: [{ name: "APP_ID", value: "7" }],
      },
    });
    expect(run).not.toHaveProperty("addedSkills");
  });

  it("starts a test run with its Model and target branch", async () => {
    await hubApi.startAgentTestRun({
      agentId: "migrate",
      applicationId: 7,
      task: "Try it",
      modelId: "claude",
      targetBranch: "konveyor/migration-1",
    });
    expect(mockedAxios.post).toHaveBeenCalledWith(`${BASE}/agentruns`, {
      metadata: {
        generateName: "ui-",
        labels: { "konveyor.io/application": "7" },
      },
      spec: {
        agentRef: "migrate",
        instructions: "Try it",
        gateway: "claude",
        env: [
          { name: "APP_ID", value: "7" },
          { name: "TARGET_BRANCH", value: "konveyor/migration-1" },
        ],
      },
    });
  });

  it("filters plan runs by Plan and fills stage timing from the AgentRuns", async () => {
    const runs = await hubApi.getPlanRuns("java-ee-to-quarkus");
    expect(runs).toHaveLength(1);
    expect(runs[0].stageRuns[0]).toMatchObject({
      stageId: "plan",
      status: "Running",
      startedAt: "2026-11-09T10:00:00Z",
    });
    expect((await hubApi.getPlanRunById("ui-abc")).applications).toEqual([
      { id: 12, name: "#12" },
    ]);
  });

  it("starts one workflow run per application", async () => {
    const response = await hubApi.startApplicationMigrations({
      applicationIds: [12, 7],
      planSelection: "single",
      planId: "java-ee-to-quarkus",
      targetBranch: "konveyor/migration-1",
      modelId: "claude",
    });
    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    expect(bodyOf(mockedAxios.post.mock.calls[1])).toMatchObject({
      metadata: { labels: { "konveyor.io/application": "7" } },
      spec: { workflowRef: "java-ee-to-quarkus", gateway: "claude" },
    });
    expect(response.planRuns).toHaveLength(2);
  });
});
