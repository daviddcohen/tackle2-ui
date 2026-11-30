import { RenameNotSupportedError } from "@app/agentic";
import type * as Crd from "@app/api/agentic/contract";
import { withCapabilities } from "@app/test-config/capabilities";

import {
  controllerObject,
  hubReply,
  serveHub,
  writesOf,
} from "./__fixtures__/hub-server";
import {
  createSkillCollection,
  getSkillCollectionById,
  getSkillCollections,
  updateSkillCollection,
  updateSkillCollectionAgents,
  updateSkillCollectionMemberships,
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
  });

  it("creates a collection named and annotated from its display name", async () => {
    withCapabilities({ entityDescriptions: false });
    const requests = serveHub(routes);
    await createSkillCollection({
      name: "Java EE",
      description: "",
      skills: [{ id: "plan" }],
    });
    expect(requests.at(-1)).toMatchObject({
      method: "POST",
      path: `${HUB}/skillcollections`,
      body: {
        metadata: {
          name: "java-ee",
          annotations: { "konveyor.io/display-name": "Java EE" },
        },
        spec: { skills: [{ name: "plan", skillCardRef: "plan" }] },
      },
    });
  });

  it("writes the proposed display name and description when served", async () => {
    const requests = serveHub(routes);
    await updateSkillCollection({
      id: "ops",
      name: "Operations",
      description: "Runbooks",
      skills: [{ id: "house-rules" }],
    });
    expect(requests.at(-1)?.body).toEqual({
      metadata: { name: "ops" },
      spec: {
        displayName: "Operations",
        description: "Runbooks",
        skills: [{ name: "probe", skillCardRef: "house-rules" }],
      },
    });
  });

  it("refuses a rename it cannot store, before any write", async () => {
    withCapabilities({ entityDescriptions: false });
    const requests = serveHub(routes);
    await expect(
      updateSkillCollection({
        id: "java",
        name: "Jakarta",
        description: "",
        skills: [],
      })
    ).rejects.toThrow(RenameNotSupportedError);
    expect(writesOf(requests)).toEqual([]);
  });

  it("saves a collection without duplicating controller-owned members", async () => {
    withCapabilities({ entityDescriptions: false });
    const requests = serveHub(routes);
    const current = await getSkillCollectionById("java");
    await updateSkillCollection({
      id: "java",
      name: current.name,
      description: "",
      skills: current.skills.map(({ id }) => ({ id })),
    });
    expect(requests.at(-1)?.body).toEqual({
      metadata: { name: "java" },
      spec: java.spec,
    });
  });

  it("classifies a name in use", async () => {
    serveHub({
      ...routes,
      [`POST ${HUB}/skillcollections`]: hubReply(500, {
        error: 'skillcollections.konveyor.io "java" already exists',
      }),
    });
    await expect(
      createSkillCollection({ name: "Java", description: "", skills: [] })
    ).rejects.toMatchObject({ agenticReason: "AlreadyExists", field: "name" });
  });

  describe("memberships edited from the Skill", () => {
    it("moves a Skill between collections with one PUT per changed collection", async () => {
      const requests = serveHub(routes);
      await updateSkillCollectionMemberships({
        skillId: "plan",
        collections: [{ id: "java-migration-skills" }, { id: "ops" }],
      });
      expect(
        requests
          .filter(({ method }) => method === "PUT")
          .map(({ path, body }) => [path, body])
      ).toEqual([
        [
          `${HUB}/skillcollections/java`,
          {
            metadata: { name: "java" },
            spec: {
              skills: [
                { name: "bundle", source: "https://git.example.com/skills" },
              ],
            },
          },
        ],
        [
          `${HUB}/skillcollections/ops`,
          {
            metadata: { name: "ops" },
            spec: {
              skills: [
                { name: "probe", skillCardRef: "house-rules" },
                { name: "plan", skillCardRef: "plan" },
              ],
            },
          },
        ],
      ]);
    });

    it("refuses changes the CRDs cannot hold, before any write", async () => {
      const requests = serveHub(routes);
      // Provided by the collection's source entry.
      await expect(
        updateSkillCollectionMemberships({
          skillId: "java-bundle",
          collections: [],
        })
      ).rejects.toThrow(
        "Java bundle comes from an image or source entry of Java and cannot be removed here."
      );
      // Operator-managed.
      await expect(
        updateSkillCollectionMemberships({ skillId: "plan", collections: [] })
      ).rejects.toThrow(
        "java-migration-skills is managed by Konveyor and cannot be changed here."
      );
      await expect(
        updateSkillCollectionMemberships({
          skillId: "plan",
          collections: [{ id: "java-migration-skills" }, { id: "missing" }],
        })
      ).rejects.toThrow("not found: missing");
      // The only entry of "ops".
      await expect(
        updateSkillCollectionMemberships({
          skillId: "house-rules",
          collections: [{ id: "java-migration-skills" }],
        })
      ).rejects.toThrow(
        `${houseRules.spec.displayName} is the only skill in ops. A skill collection needs at least one skill.`
      );
      expect(writesOf(requests)).toEqual([]);
    });

    it("refuses an unknown SkillCard as not found, before any write", async () => {
      const requests = serveHub(routes);
      await expect(
        updateSkillCollectionMemberships({
          skillId: "missing-card",
          collections: [{ id: "ops" }],
        })
      ).rejects.toMatchObject({ agenticReason: "NotFound" });
      expect(writesOf(requests)).toEqual([]);
    });
  });

  describe("Agents edited from the collection", () => {
    it("sets the Agents of a collection with one PUT per changed Agent", async () => {
      const requests = serveHub(routes);
      await updateSkillCollectionAgents({
        collectionId: "java",
        agents: [{ id: "migration-agent" }],
      });
      expect(
        requests
          .filter(({ method }) => method === "PUT")
          .map(({ path, body }) => [path, body])
      ).toEqual([
        [
          `${HUB}/agents/migration-agent`,
          {
            metadata: { name: "migration-agent" },
            spec: { ...exampleAgent.spec, skillCollections: [{ ref: "java" }] },
          },
        ],
      ]);
    });

    it("adds a new collection only to the Agents selected, checked before the create", async () => {
      withCapabilities({ entityDescriptions: false });
      // A deleted "java-ee" is still named by the operator's plan Agent and
      // by a user's own Agent.
      const naming = { skillCollections: [{ ref: "java-ee" }] };
      const agents = [
        exampleAgent,
        { ...planAgent, spec: { ...planAgent.spec, ...naming } },
        {
          metadata: { name: "own-agent" },
          spec: { ...exampleAgent.spec, ...naming },
        },
      ];
      const javaEe = {
        name: "Java EE",
        description: "",
        skills: [{ id: "plan" }],
      };
      let requests = serveHub({
        ...routes,
        [`GET ${HUB}/agents`]: agents,
        [`GET ${HUB}/skillcollections/java-ee`]: {
          metadata: { name: "java-ee" },
          spec: { skills: [{ name: "plan", skillCardRef: "plan" }] },
        },
      });
      const selected = [{ id: "migration-agent" }];
      const created = await createSkillCollection({
        ...javaEe,
        agents: selected,
      });
      await updateSkillCollectionAgents({
        collectionId: created.id,
        agents: selected,
        isNew: true,
      });
      expect(writesOf(requests)).toEqual([
        `POST ${HUB}/skillcollections`,
        `PUT ${HUB}/agents/migration-agent`,
      ]);

      // A selected operator-managed or unknown Agent is refused before the
      // collection is created.
      requests = serveHub(routes);
      await expect(
        createSkillCollection({
          ...javaEe,
          agents: [{ id: "migration-plan-agent" }],
        })
      ).rejects.toThrow(
        "migration-plan-agent is managed by Konveyor and cannot be changed here."
      );
      await expect(
        createSkillCollection({ ...javaEe, agents: [{ id: "missing" }] })
      ).rejects.toThrow("Agents not found: missing.");
      expect(writesOf(requests)).toEqual([]);
    });

    it("leaves every Agent as it is when none are given, and removes the collection from all for none", async () => {
      const usingJava = {
        metadata: { name: "own-agent" },
        spec: { ...exampleAgent.spec, skillCollections: [{ ref: "java" }] },
      };
      const agentRequests = (requests: { path: string }[]) =>
        requests.filter(({ path }) => path.startsWith(`${HUB}/agents`));
      // Not known (the Agents could not be read): nothing is read or written.
      let requests = serveHub({
        ...routes,
        [`GET ${HUB}/agents`]: [exampleAgent, usingJava],
      });
      await updateSkillCollectionAgents({
        collectionId: "java",
        agents: undefined,
      });
      await createSkillCollection({
        name: "Java EE",
        description: "",
        skills: [{ id: "plan" }],
        agents: undefined,
      });
      expect(agentRequests(requests)).toEqual([]);
      expect(writesOf(requests)).toEqual([`POST ${HUB}/skillcollections`]);

      // None: the collection leaves the Agent that uses it.
      requests = serveHub({
        ...routes,
        [`GET ${HUB}/agents`]: [exampleAgent, usingJava],
      });
      await updateSkillCollectionAgents({ collectionId: "java", agents: [] });
      expect(writesOf(requests)).toEqual([`PUT ${HUB}/agents/own-agent`]);
      expect(requests.at(-1)?.body).toMatchObject({
        spec: { skillCollections: [] },
      });
    });

    it("refuses an unknown collection and operator-managed Agents, before any write", async () => {
      const requests = serveHub(routes);
      await expect(
        updateSkillCollectionAgents({
          collectionId: "missing",
          agents: [{ id: "migration-agent" }],
        })
      ).rejects.toMatchObject({ agenticReason: "NotFound" });
      await expect(
        updateSkillCollectionAgents({
          collectionId: "java",
          agents: [{ id: "migration-agent" }, { id: "migration-plan-agent" }],
        })
      ).rejects.toThrow(
        "migration-plan-agent is managed by Konveyor and cannot be changed here."
      );
      expect(writesOf(requests)).toEqual([]);
    });
  });
});
