import axios from "axios";

import {
  createAgent,
  createAgentRun,
  createGateway,
  createWorkflowRun,
  deleteGateway,
  getAgent,
  getAgents,
  getSkillCards,
  getWorkflow,
  getWorkflows,
  updateGateway,
} from "./agent-runs";

jest.mock("axios");

const mockedAxios = jest.mocked(axios);

describe("agentic run request serialization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.post.mockResolvedValue({ data: { metadata: {}, spec: {} } });
  });

  it("sends the AgentRun supervision mode in execution", async () => {
    await createAgentRun({
      agentRef: "migrate",
      params: { dry_run: "true", attempts: "3" },
      mode: "approve",
    });

    expect(mockedAxios.post).toHaveBeenCalledWith(expect.any(String), {
      metadata: { generateName: "ui-" },
      spec: {
        agentRef: "migrate",
        params: [
          { name: "dry_run", value: "true" },
          { name: "attempts", value: "3" },
        ],
        execution: { mode: "approve" },
      },
    });
  });

  it("sends askUser alongside the supervision mode in execution", async () => {
    await createAgentRun({
      agentRef: "migrate",
      mode: "approve",
      askUser: true,
    });

    expect(mockedAxios.post).toHaveBeenCalledWith(expect.any(String), {
      metadata: { generateName: "ui-" },
      spec: {
        agentRef: "migrate",
        execution: { mode: "approve", askUser: true },
      },
    });
  });

  it("omits askUser from execution unless the run opts in", async () => {
    await createAgentRun({ agentRef: "migrate", mode: "auto", askUser: false });

    const body = mockedAxios.post.mock.calls[0][1] as {
      spec: { execution?: Record<string, unknown> };
    };
    expect(body.spec.execution).toEqual({ mode: "auto" });
  });

  it("preserves workflow run parameter names for controller-side routing", async () => {
    await createWorkflowRun({
      workflowRef: "migrate-app",
      params: { application_name: "coolstore", verify_only: "false" },
    });

    expect(mockedAxios.post).toHaveBeenCalledWith(expect.any(String), {
      metadata: { generateName: "ui-" },
      spec: {
        workflowRef: "migrate-app",
        params: [
          { name: "application_name", value: "coolstore" },
          { name: "verify_only", value: "false" },
        ],
      },
    });
  });
});

describe("Gateway writes", () => {
  const spec = {
    provider: "anthropic",
    endpoint: "https://api.anthropic.com",
    credentialRef: { secretName: "anthropic-credentials", key: "api-key" },
    model: { name: "claude-sonnet-4-6", contextWindow: 200000 },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.post.mockResolvedValue({ data: { metadata: {}, spec } });
    mockedAxios.put.mockResolvedValue({ data: "" });
    mockedAxios.delete.mockResolvedValue({ data: "" });
  });

  it("creates, replaces and deletes a Gateway by resource name", async () => {
    await createGateway("claude", spec);
    expect(mockedAxios.post).toHaveBeenCalledWith("/hub/agentic/gateways", {
      metadata: { name: "claude" },
      spec,
    });

    await expect(updateGateway("claude", spec)).resolves.toBeUndefined();
    expect(mockedAxios.put).toHaveBeenCalledWith(
      "/hub/agentic/gateways/claude",
      { metadata: { name: "claude" }, spec }
    );

    await expect(deleteGateway("a b")).resolves.toBeUndefined();
    expect(mockedAxios.delete).toHaveBeenCalledWith(
      "/hub/agentic/gateways/a%20b"
    );
  });
});

describe("agentic catalog list requests", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.get.mockResolvedValue({ data: [] });
  });

  // The hub lists every CR in the namespace unless filtered; the catalog
  // keeps to hub-managed ones (konveyor/tackle2-hub#1186).
  it("lists only hub-managed agents", async () => {
    await getAgents();

    expect(mockedAxios.get).toHaveBeenCalledWith(
      "/hub/agentic/agents?filter=managed:true"
    );
  });

  it("lists only hub-managed workflows", async () => {
    await getWorkflows();

    expect(mockedAxios.get).toHaveBeenCalledWith(
      "/hub/agentic/workflows?filter=managed:true"
    );
  });

  it("gets a single agent or workflow by name without a filter", async () => {
    await getAgent("my-agent");
    await getWorkflow("my-workflow");

    expect(mockedAxios.get).toHaveBeenNthCalledWith(
      1,
      "/hub/agentic/agents/my-agent"
    );
    expect(mockedAxios.get).toHaveBeenNthCalledWith(
      2,
      "/hub/agentic/workflows/my-workflow"
    );
  });

  it("sends no filter where the Hub takes none", async () => {
    await getSkillCards();
    expect(mockedAxios.get).toHaveBeenCalledWith("/hub/agentic/skills");
  });
});

describe("create metadata", () => {
  it("sends the annotations a create is given", async () => {
    jest.clearAllMocks();
    mockedAxios.post.mockResolvedValue({ data: { metadata: {}, spec: {} } });
    const metadata = {
      name: "code-migrator",
      annotations: { "konveyor.io/display-name": "Code Migrator" },
    };
    await createAgent(metadata, {
      image: "quay.io/konveyor/agent-java:latest",
    });
    expect(mockedAxios.post).toHaveBeenCalledWith("/hub/agentic/agents", {
      metadata,
      spec: { image: "quay.io/konveyor/agent-java:latest" },
    });
  });
});
