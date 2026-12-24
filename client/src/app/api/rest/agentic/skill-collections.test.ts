import type * as Crd from "@app/api/agentic/contract";
import { withoutCapabilities } from "@app/test-config/capabilities";

import {
  controllerObject,
  hubReply,
  serveHub,
  writesOf,
} from "./__fixtures__/hub-server";
import {
  createSkillCollection,
  getSkillCollections,
  updateSkillCollection,
  updateSkillCollectionAgents,
} from "./skill-collections";

const HUB = "/hub/agentic";

const defaults = controllerObject("SkillCollection", "java-migration-skills");
const planCard = controllerObject("SkillCard", "plan");
const houseRules = controllerObject("SkillCard", "house-rules");
const exampleAgent = controllerObject("Agent", "migration-agent");
const planAgent = controllerObject("Agent", "migration-plan-agent");

const java: Crd.SkillCollection = {
  metadata: {
    name: "java",
    annotations: { "konveyor.io/display-name": "Java" },
  },
  spec: {
    skills: [
      { name: "plan", skillCardRef: "plan" },
      { name: "bundle", source: "https://git.example.com/skills" },
    ],
  },
  status: { resolvedSkills: ["plan", "java-bundle"] },
};

const ops: Crd.SkillCollection = {
  metadata: { name: "ops" },
  spec: { skills: [{ name: "probe", skillCardRef: "house-rules" }] },
};

const routes = {
  [`GET ${HUB}/skillcollections`]: [defaults, java, ops],
  [`GET ${HUB}/skillcollections/java`]: java,
  [`GET ${HUB}/skillcollections/ops`]: ops,
  [`GET ${HUB}/skills`]: [planCard, houseRules],
  [`GET ${HUB}/skills/plan`]: planCard,
  [`GET ${HUB}/skills/house-rules`]: houseRules,
  [`GET ${HUB}/skills/java-bundle`]: {
    metadata: { name: "java-bundle" },
    spec: {
      displayName: "Java bundle",
      source: "https://git.example.com/skills",
    },
  },
  [`GET ${HUB}/agents`]: [exampleAgent, planAgent],
};

describe("Skill collections on the Hub", () => {
  it("lists collections with display names and member Skill names", async () => {
    serveHub(routes);
    const collections = await getSkillCollections();
    expect(collections.map(({ id, name }) => [id, name])).toEqual([
      ["java-migration-skills", "java-migration-skills"],
      ["java", "Java"],
      ["ops", "ops"],
    ]);
    expect(collections[0].operatorManaged).toBe(true);
    expect(collections[1].skills).toEqual([
      { id: "plan", name: planCard.spec.displayName },
      { id: "java-bundle", name: "java-bundle" },
    ]);
    // The member its Git source provides, not a card entry.
    expect(collections[1].controllerOwned).toEqual(["java-bundle"]);
    expect(collections[2].controllerOwned).toBeUndefined();
  });

  it("creates a collection named and annotated from its display name", async () => {
    withoutCapabilities();
    const requests = serveHub(routes);
    await createSkillCollection({
      name: "Java EE",
      description: "Not stored",
      skills: [{ id: "plan" }],
    });
    expect(requests.at(-1)).toEqual({
      method: "POST",
      path: `${HUB}/skillcollections`,
      query: "",
      body: {
        metadata: {
          name: "java-ee",
          annotations: { "konveyor.io/display-name": "Java EE" },
        },
        spec: { skills: [{ name: "plan", skillCardRef: "plan" }] },
      },
    });
  });

  it("with `entityDescriptions`, writes the new name and description to the spec", async () => {
    const requests = serveHub(routes);
    await updateSkillCollection({
      id: "ops",
      name: "Operations",
      description: "Runbooks",
      skills: { add: [], remove: [] },
    });
    expect(requests.at(-1)?.body).toEqual({
      metadata: { name: "ops" },
      spec: {
        ...ops.spec,
        displayName: "Operations",
        description: "Runbooks",
      },
    });
  });

  it("writes the added and removed skills over the collection as it is now", async () => {
    withoutCapabilities();
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/skillcollections/java`]: {
        ...java,
        spec: {
          skills: [
            ...(java.spec.skills ?? []),
            { name: "execute", skillCardRef: "added-by-both" },
            { name: "test", skillCardRef: "added-meanwhile" },
          ],
        },
      },
    });
    await updateSkillCollection({
      id: "java",
      name: "Java",
      description: "Not stored",
      skills: {
        // The Git source already provides "java-bundle".
        add: [
          { id: "added-by-both" },
          { id: "java-bundle" },
          { id: "execute" },
        ],
        remove: [{ id: "plan" }, { id: "removed-meanwhile" }],
      },
    });
    expect(requests.at(-1)?.body).toEqual({
      metadata: { name: "java" },
      spec: {
        skills: [
          { name: "bundle", source: "https://git.example.com/skills" },
          { name: "execute", skillCardRef: "added-by-both" },
          { name: "test", skillCardRef: "added-meanwhile" },
          { name: "execute-2", skillCardRef: "execute" },
        ],
      },
    });
  });

  it("refuses to remove the last entry, before any write", async () => {
    const requests = serveHub(routes);
    await expect(
      updateSkillCollection({
        id: "ops",
        name: "ops",
        description: "",
        skills: { add: [], remove: [{ id: "house-rules" }] },
      })
    ).rejects.toMatchObject({ refusal: "lastSkill" });
    expect(writesOf(requests)).toEqual([]);
  });

  describe("Agents edited from the collection", () => {
    const agentRoutes = (agents: Crd.AgentResource[]) =>
      Object.fromEntries([
        [`GET ${HUB}/agents`, agents],
        ...agents.map((agent) => [
          `GET ${HUB}/agents/${agent.metadata.name}`,
          agent,
        ]),
      ]);
    const usingJava = {
      metadata: { name: "own-agent" },
      spec: { ...exampleAgent.spec, skillCollections: [{ ref: "java" }] },
    };

    it("writes only the Agents added and removed, each over its spec as it is now", async () => {
      const requests = serveHub({
        ...routes,
        ...agentRoutes([exampleAgent, planAgent, usingJava]),
      });
      await updateSkillCollectionAgents({
        collectionId: "java",
        add: [{ id: "migration-agent" }],
        remove: [{ id: "own-agent" }],
      });
      expect(
        requests
          .filter(({ method }) => method === "PUT")
          .map(({ body }) => body)
      ).toEqual([
        {
          metadata: { name: "migration-agent" },
          spec: { ...exampleAgent.spec, skillCollections: [{ ref: "java" }] },
        },
        {
          metadata: { name: "own-agent" },
          spec: { ...exampleAgent.spec, skillCollections: [] },
        },
      ]);
    });

    it("creates no collection when a picked Agent is the operator's", async () => {
      const requests = serveHub(routes);
      await expect(
        createSkillCollection({
          name: "Java EE",
          description: "",
          skills: [{ id: "plan" }],
          agents: [{ id: "migration-agent" }, { id: "migration-plan-agent" }],
        })
      ).rejects.toMatchObject({
        result: {
          done: [],
          failed: [
            {
              owner: { id: "migration-plan-agent" },
              refusal: "operatorManaged",
            },
          ],
        },
      });
      expect(writesOf(requests)).toEqual([]);
    });

    it("tries every Agent and names those written and those that failed", async () => {
      const otherAgent = {
        metadata: { name: "other-agent" },
        spec: { ...exampleAgent.spec },
      };
      const requests = serveHub({
        ...routes,
        ...agentRoutes([exampleAgent, planAgent, otherAgent, usingJava]),
        [`PUT ${HUB}/agents/migration-agent`]: hubReply(500, {
          error: "etcd is unavailable",
        }),
      });
      await expect(
        updateSkillCollectionAgents({
          collectionId: "java",
          add: [
            { id: "migration-agent" },
            { id: "migration-plan-agent" },
            { id: "deleted-agent" },
            { id: "other-agent" },
          ],
          remove: [{ id: "own-agent" }],
        })
      ).rejects.toMatchObject({
        result: {
          done: [{ id: "other-agent" }, { id: "own-agent" }],
          failed: [
            {
              owner: { id: "migration-agent" },
              message: "etcd is unavailable",
            },
            {
              owner: { id: "migration-plan-agent" },
              refusal: "operatorManaged",
            },
            {
              owner: { id: "deleted-agent", name: "deleted-agent" },
              refusal: "notFound",
            },
          ],
        },
      });
      expect(writesOf(requests)).toEqual([
        `PUT ${HUB}/agents/migration-agent`,
        `PUT ${HUB}/agents/other-agent`,
        `PUT ${HUB}/agents/own-agent`,
      ]);
    });
  });
});
