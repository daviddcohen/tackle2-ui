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

  it("deletes by resource name", async () => {
    const requests = serveHub({});
    await deleteAgent("migration-agent");
    expect(writesOf(requests)).toEqual([
      `DELETE ${HUB}/agents/migration-agent`,
    ]);
  });
});
