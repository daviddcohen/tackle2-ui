import { withoutCapabilities } from "@app/test-config/capabilities";

import {
  controllerObject,
  hubReply,
  serveHub,
  writesOf,
} from "./__fixtures__/hub-server";
import { createAgent, getAgentUses, getAgents, updateAgent } from "./agents";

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
  name: "Spring Boot 3 upgrade",
  description: "Upgrades Spring Boot",
  model: { id: "gcp-vertex-ai" },
  skills: [{ id: "javaee-to-quarkus" }],
  skillCollections: [{ id: "java" }],
  prompt: "Upgrade.",
  capabilities: ["code-edit"],
  parameters: [],
};

/** An edit that changes nothing. */
const unchanged = {
  id: "migration-agent",
  skills: { add: [], remove: [] },
  skillCollections: { add: [], remove: [] },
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

  it("lists Agents with the id of a Model that cannot be read", async () => {
    serveHub({ ...routes, [`GET ${HUB}/gateways`]: hubReply(403) });
    const [agent] = await getAgents();
    expect(agent.model).toEqual({ id: "gcp-vertex-ai", name: "gcp-vertex-ai" });
  });

  it("creates an Agent with the image of the operator's Agents", async () => {
    withoutCapabilities();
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
    });
    expect(requests.at(-1)?.body).toEqual({
      metadata: {
        name: "spring-boot-3-upgrade",
        annotations: { "konveyor.io/display-name": "Spring Boot 3 upgrade" },
      },
      spec: {
        image: "registry.example/agent-java:v1",
        prompt: "Upgrade.",
        gateways: [{ ref: "gcp-vertex-ai" }],
        skillCards: [{ ref: "javaee-to-quarkus" }],
        skillCollections: [{ ref: "java" }],
        params: [],
      },
    });
  });

  // No page shows the image, so a guessed one would stay unseen.
  it("creates no Agent when the operator's Agents cannot be read", async () => {
    const requests = serveHub({ [`GET ${HUB}/agents`]: hubReply(500) });
    await expect(createAgent(request)).rejects.toThrow();
    expect(writesOf(requests)).toEqual([]);
  });

  describe("when another user changed the Agent meanwhile", () => {
    const changedSpec = {
      ...exampleAgent.spec,
      displayName: "Migration agent",
      description: "Their description",
      capabilities: ["their-capability"],
      gateways: [{ ref: "their-model" }, { ref: "second-model" }],
      skillCards: [
        { ref: "javaee-to-quarkus", tiers: ["frontier"] },
        { ref: "added-by-both" },
        { ref: "added-meanwhile" },
      ],
      skillCollections: [{ ref: "java" }, { ref: "added-meanwhile" }],
      params: [{ name: "target", type: "string", default: "quarkus" }],
    };
    const changedRoutes = {
      ...routes,
      [`GET ${HUB}/agents/migration-agent`]: {
        ...annotated,
        spec: changedSpec,
      },
    };

    it("keeps what the other user saved, and returns the saved Agent", async () => {
      const requests = serveHub(changedRoutes);
      const saved = await updateAgent({ ...unchanged, prompt: "New prompt" });
      expect(requests.at(-1)?.body).toEqual({
        metadata: { name: "migration-agent" },
        spec: { ...changedSpec, prompt: "New prompt" },
      });
      expect(saved).toMatchObject({
        prompt: "New prompt",
        model: { id: "their-model" },
        skills: [
          { id: "javaee-to-quarkus" },
          { id: "added-by-both" },
          { id: "added-meanwhile" },
        ],
      });
    });

    it("applies the user's adds and removes to the lists as they are now", async () => {
      const requests = serveHub(changedRoutes);
      await updateAgent({
        ...unchanged,
        skills: {
          add: [{ id: "added-by-both" }, { id: "added" }],
          remove: [{ id: "removed-by-both" }],
        },
        skillCollections: {
          add: [{ id: "spring" }],
          remove: [{ id: "java" }],
        },
      });
      expect(requests.at(-1)?.body).toEqual({
        metadata: { name: "migration-agent" },
        spec: {
          ...changedSpec,
          skillCards: [...changedSpec.skillCards, { ref: "added" }],
          skillCollections: [{ ref: "added-meanwhile" }, { ref: "spring" }],
        },
      });
    });

    it("writes no gateway once the Model is emptied", async () => {
      const requests = serveHub({
        ...changedRoutes,
        [`GET ${HUB}/agents/migration-agent`]: {
          metadata: { name: "migration-agent" },
          spec: { ...changedSpec, gateways: [{ ref: "claude" }] },
        },
      });
      await updateAgent({ ...unchanged, model: { id: "" } });
      expect(requests.at(-1)?.body).toMatchObject({ spec: { gateways: [] } });
    });

    it("writes the Model the user chose, and keeps the further gateways", async () => {
      const requests = serveHub(changedRoutes);
      await updateAgent({ ...unchanged, model: { id: "gcp-vertex-ai" } });
      expect(requests.at(-1)?.body).toEqual({
        metadata: { name: "migration-agent" },
        spec: {
          ...changedSpec,
          gateways: [{ ref: "gcp-vertex-ai" }, { ref: "second-model" }],
        },
      });
    });
  });

  it("counts what unlisted Agents use as used", async () => {
    // The Hub deletes what is in use, so every use has to count: a second
    // gateway, and what an Agent applied with kubectl (no managed label) names.
    const twoGateways = {
      ...annotated,
      metadata: {
        ...annotated.metadata,
        labels: { "konveyor.io/managed": "true" },
      },
      spec: {
        ...annotated.spec,
        gateways: [{ ref: "gcp-vertex-ai" }, { ref: "aws-bedrock" }],
        skillCards: [{ ref: "javaee-to-quarkus" }],
      },
    };
    const unlisted = {
      metadata: { name: "kubectl-agent" },
      spec: {
        image: "agent",
        gateways: [{ ref: "anthropic" }],
        skillCards: [{ ref: "plan" }],
        skillCollections: [{ ref: "java-migration-skills" }],
      },
    };
    const requests = serveHub({
      [`GET ${HUB}/agents`]: [twoGateways, unlisted],
    });
    expect(await getAgentUses()).toEqual([
      {
        id: "migration-agent",
        name: "Migration agent",
        modelIds: ["gcp-vertex-ai", "aws-bedrock"],
        skillIds: ["javaee-to-quarkus"],
        collectionIds: [],
        isListed: true,
      },
      {
        id: "kubectl-agent",
        name: "kubectl-agent",
        modelIds: ["anthropic"],
        skillIds: ["plan"],
        collectionIds: ["java-migration-skills"],
        isListed: false,
      },
    ]);
    expect(
      requests.find(({ path }) => path === `${HUB}/agents`)?.query
    ).toEqual("");
  });
});
