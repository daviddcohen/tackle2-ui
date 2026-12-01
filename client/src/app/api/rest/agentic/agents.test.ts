import { RenameNotSupportedError } from "@app/agentic";
import { DEFAULT_AGENT_IMAGE } from "@app/agentic/adapters";
import { withCapabilities } from "@app/test-config/capabilities";

import {
  controllerObject,
  hubReply,
  serveHub,
  writesOf,
} from "./__fixtures__/hub-server";
import {
  createAgent,
  deleteAgent,
  getAgentById,
  getAgentModelUses,
  getAgents,
  updateAgent,
} from "./agents";

const HUB = "/hub/agentic";

const exampleAgent = controllerObject("Agent", "migration-agent");
const planAgent = controllerObject("Agent", "migration-plan-agent");
const quarkusCard = controllerObject("SkillCard", "javaee-to-quarkus");
const vertex = controllerObject("Gateway", "gcp-vertex-ai");

const annotated = {
  ...exampleAgent,
  metadata: {
    ...exampleAgent.metadata,
    annotations: { "konveyor.io/display-name": "Migration agent" },
  },
};

const routes = {
  [`GET ${HUB}/agents`]: [annotated, planAgent],
  [`GET ${HUB}/agents/migration-agent`]: annotated,
  [`GET ${HUB}/skills`]: [quarkusCard],
  [`GET ${HUB}/gateways`]: [
    {
      ...vertex,
      metadata: {
        ...vertex.metadata,
        annotations: { "konveyor.io/display-name": "Gemini on Vertex" },
      },
    },
  ],
  [`GET ${HUB}/skillcollections`]: [],
};

const request = {
  name: "Migration agent",
  description: "",
  model: { id: "gcp-vertex-ai" },
  skills: [{ id: "javaee-to-quarkus" }],
  skillCollections: [],
  prompt: exampleAgent.spec.prompt ?? "",
  capabilities: [],
  parameters: [],
};

describe("Agents on the Hub", () => {
  it("lists managed Agents with the names of their Skills and Model", async () => {
    const requests = serveHub(routes);
    const [agent, plan] = await getAgents();
    expect(agent).toMatchObject({
      id: "migration-agent",
      name: "Migration agent",
      model: { id: "gcp-vertex-ai", name: "Gemini on Vertex" },
      skills: [{ id: "javaee-to-quarkus", name: quarkusCard.spec.displayName }],
    });
    expect(plan.operatorManaged).toBe(true);
    expect(
      requests.find(({ path }) => path === `${HUB}/agents`)?.query
    ).toEqual("?filter=managed:true");
  });

  it("shows reference ids when a joined list cannot be read", async () => {
    serveHub({
      ...routes,
      [`GET ${HUB}/gateways`]: hubReply(403, { error: "forbidden" }),
    });
    const agent = await getAgentById("migration-agent");
    expect(agent.model).toEqual({ id: "gcp-vertex-ai", name: "gcp-vertex-ai" });
  });

  it("creates an Agent with the default image and its display name", async () => {
    const requests = serveHub(routes);
    await createAgent({
      ...request,
      name: "Spring Boot 3 upgrade",
      description: "Upgrades Spring Boot",
      capabilities: ["code-edit"],
    });
    expect(requests.at(-1)).toMatchObject({
      method: "POST",
      path: `${HUB}/agents`,
      body: {
        metadata: {
          name: "spring-boot-3-upgrade",
          annotations: { "konveyor.io/display-name": "Spring Boot 3 upgrade" },
        },
        spec: {
          image: DEFAULT_AGENT_IMAGE,
          displayName: "Spring Boot 3 upgrade",
          description: "Upgrades Spring Boot",
          capabilities: ["code-edit"],
          gateways: [{ ref: "gcp-vertex-ai" }],
          skillCards: [{ ref: "javaee-to-quarkus" }],
        },
      },
    });
  });

  it("creates an Agent with the image the operator gave its own Agents", async () => {
    // The operator writes its release image into the Agents it ships.
    const released = {
      ...planAgent,
      spec: { ...planAgent.spec, image: "registry.example/agent-java:v1" },
    };
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/agents`]: [annotated, released],
    });
    await createAgent(request);
    expect(requests.at(-1)).toMatchObject({
      method: "POST",
      path: `${HUB}/agents`,
      body: { spec: { image: "registry.example/agent-java:v1" } },
    });
  });

  it.each([
    ["no operator-managed Agent is listed", [annotated]],
    ["the Agents cannot be read", hubReply(500, { error: "unavailable" })],
  ])(
    "creates an Agent with the default image when %s",
    async (_case, agents) => {
      const requests = serveHub({ ...routes, [`GET ${HUB}/agents`]: agents });
      await createAgent(request);
      expect(requests.at(-1)).toMatchObject({
        method: "POST",
        body: { spec: { image: DEFAULT_AGENT_IMAGE } },
      });
    }
  );

  it("sends no proposed fields while they are off", async () => {
    withCapabilities({ entityDescriptions: false, agentCapabilities: false });
    const requests = serveHub(routes);
    await updateAgent({ id: "migration-agent", ...request });
    expect(requests.at(-1)).toEqual({
      method: "PUT",
      path: `${HUB}/agents/migration-agent`,
      query: "",
      body: {
        metadata: { name: "migration-agent" },
        spec: { ...exampleAgent.spec, params: [], skillCollections: [] },
      },
    });
  });

  it("refuses a rename it cannot store, before any write", async () => {
    withCapabilities({ entityDescriptions: false });
    const requests = serveHub(routes);
    await expect(
      updateAgent({ id: "migration-agent", ...request, name: "Renamed" })
    ).rejects.toThrow(RenameNotSupportedError);
    expect(writesOf(requests)).toEqual([]);
  });

  it("renames through the proposed display name when served", async () => {
    const requests = serveHub(routes);
    await updateAgent({ id: "migration-agent", ...request, name: "Renamed" });
    expect(requests.at(-1)?.body).toMatchObject({
      spec: { displayName: "Renamed" },
    });
  });

  it("names the request field of a Hub validation error", async () => {
    serveHub({
      ...routes,
      [`PUT ${HUB}/agents/migration-agent`]: hubReply(500, {
        error:
          'Agent.konveyor.io "migration-agent" is invalid: spec.params[0]: Invalid value: "object": a parameter with a default value cannot be required',
      }),
    });
    await expect(
      updateAgent({ id: "migration-agent", ...request })
    ).rejects.toMatchObject({
      agenticReason: "Invalid",
      field: "parameters",
      detail: "a parameter with a default value cannot be required",
    });
  });

  it("reads the Models of every Agent, the unlisted ones too, for usage", async () => {
    // A Model used as a second gateway, or by an Agent applied with kubectl
    // (no managed label), is still in use: the Hub deletes it anyway.
    const twoGateways = {
      ...annotated,
      metadata: {
        ...annotated.metadata,
        labels: { "konveyor.io/managed": "true" },
      },
      spec: {
        ...annotated.spec,
        gateways: [{ ref: "gcp-vertex-ai" }, { ref: "aws-bedrock" }],
      },
    };
    const unlisted = {
      metadata: { name: "kubectl-agent" },
      spec: { ...annotated.spec, gateways: [{ ref: "anthropic" }] },
    };
    const requests = serveHub({
      [`GET ${HUB}/agents`]: [twoGateways, unlisted],
    });
    expect(await getAgentModelUses()).toEqual([
      {
        id: "migration-agent",
        name: "Migration agent",
        modelIds: ["gcp-vertex-ai", "aws-bedrock"],
        isListed: true,
      },
      {
        id: "kubectl-agent",
        name: "kubectl-agent",
        modelIds: ["anthropic"],
        isListed: false,
      },
    ]);
    expect(
      requests.find(({ path }) => path === `${HUB}/agents`)?.query
    ).toEqual("");
  });

  it("deletes by resource name", async () => {
    const requests = serveHub({});
    await deleteAgent("migration-agent");
    expect(writesOf(requests)).toEqual([
      `DELETE ${HUB}/agents/migration-agent`,
    ]);
  });
});
