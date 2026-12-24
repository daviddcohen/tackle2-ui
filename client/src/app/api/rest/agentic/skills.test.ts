import type { SkillAttachment } from "@app/api/agentic/proposed";

import {
  controllerObject,
  hubReply,
  serveHub,
} from "./__fixtures__/hub-server";
import {
  createSkill,
  getSkills,
  updateApplicationSkills,
  updateArchetypeSkills,
  updateSkill,
  updateTargetProfileSkills,
} from "./skills";

const HUB = "/hub/agentic";

const planCard = controllerObject("SkillCard", "plan");
const quarkusCard = controllerObject("SkillCard", "javaee-to-quarkus");
const planAgent = controllerObject("Agent", "migration-plan-agent");
const exampleAgent = controllerObject("Agent", "migration-agent");

const attachment: SkillAttachment = {
  skill: "plan",
  scope: "archetype",
  resource: { id: 3, name: "Java EE" },
};

const routes = {
  [`GET ${HUB}/skills`]: [planCard, quarkusCard],
  [`GET ${HUB}/skills/plan`]: planCard,
  [`GET ${HUB}/agents`]: [planAgent, exampleAgent],
  [`GET ${HUB}/skillattachments`]: [attachment],
  [`GET ${HUB}/gateways`]: [],
  [`GET ${HUB}/skillcollections`]: [],
};

/** An update of the plan card that keeps its source. */
const planUpdate = {
  id: "plan",
  name: "Plan",
  description: planCard.spec.description ?? "",
  sourceType: "oci" as const,
  imageRef: planCard.spec.image,
  repoPath: planCard.spec.subPath,
  loadPolicy: "rule" as const,
};

describe("Skills on the Hub", () => {
  it("lists SkillCards with the Agents and Hub scopes that use them", async () => {
    const requests = serveHub(routes);
    const skills = await getSkills();
    expect(skills.map(({ id }) => id)).toEqual(["plan", "javaee-to-quarkus"]);
    expect(skills[0].associations).toEqual([
      {
        scope: "agent",
        resource: { id: "migration-plan-agent", name: "migration-plan-agent" },
      },
      { scope: "archetype", resource: { id: 3, name: "Java EE" } },
    ]);
    expect(skills[1].associations).toEqual([
      {
        scope: "agent",
        resource: { id: "migration-agent", name: "migration-agent" },
      },
    ]);
    // Only Konveyor-managed Agents.
    expect(
      requests.find(({ path }) => path === `${HUB}/agents`)?.query
    ).toEqual("?filter=managed:true");
  });

  it.each(["agents", "skillattachments"])(
    "lists Skills without associations when the %s cannot be read",
    async (list) => {
      serveHub({
        ...routes,
        [`GET ${HUB}/${list}`]: hubReply(403, { error: "forbidden" }),
      });
      const [plan] = await getSkills();
      expect(plan.id).toBe("plan");
      // Partial associations would read as "used by fewer"; none are shown.
      expect(plan.associations).toBeUndefined();
    }
  );

  it("creates a card named by its SKILL.md", async () => {
    const requests = serveHub(routes);
    const content = "---\nname: spring-boot-3\ndescription: d\n---\n# Steps";
    const skill = await createSkill({
      name: "Spring Boot 3",
      description: "Upgrades",
      sourceType: "inline",
      content,
    });
    expect(skill.id).toBe("spring-boot-3");
    expect(requests).toEqual([
      {
        method: "POST",
        path: `${HUB}/skills`,
        query: "",
        body: {
          metadata: { name: "spring-boot-3" },
          spec: {
            displayName: "Spring Boot 3",
            description: "Upgrades",
            inline: content,
          },
        },
      },
    ]);
  });

  it("adds SKILL.md frontmatter to inline content without one", async () => {
    const requests = serveHub(routes);
    await createSkill({
      name: "Spring Boot 3",
      description: "",
      sourceType: "inline",
      content: "# Steps",
    });
    // The controller refuses inline content without it: the card would
    // never be Ready. Without a description, the name describes it.
    expect(requests[0].body).toMatchObject({
      metadata: { name: "spring-boot-3" },
      spec: {
        inline:
          '---\nname: "spring-boot-3"\ndescription: "Spring Boot 3"\n---\n\n# Steps',
      },
    });
  });

  it("updates a card over its current spec", async () => {
    const requests = serveHub(routes);
    await updateSkill({ ...planUpdate, name: "Plan (v2)" });
    expect(requests.at(-1)?.body).toEqual({
      metadata: { name: "plan" },
      spec: { ...planCard.spec, displayName: "Plan (v2)" },
    });
  });

  it("keeps every stored field of a skill that is only renamed", async () => {
    const spec = {
      displayName: "House rules",
      description: "Rules",
      type: "rule",
      futureField: true,
      inline: '---\nname: "house-rules"\ndescription: "Rules"\n---\n\n# Rules',
    };
    const requests = serveHub({
      [`GET ${HUB}/skills/house-rules`]: {
        metadata: { name: "house-rules" },
        spec,
      },
    });
    await updateSkill({ id: "house-rules", name: "Our rules" });
    expect(requests.at(-1)).toMatchObject({
      method: "PUT",
      body: { spec: { ...spec, displayName: "Our rules" } },
    });
  });

  it("replaces the skills of a Hub entity by SkillCard name", async () => {
    const requests = serveHub({});
    await updateArchetypeSkills({ archetypeId: 3, skills: [{ id: "plan" }] });
    await updateTargetProfileSkills({
      archetypeId: 3,
      targetProfileId: 11,
      skills: [],
    });
    await updateApplicationSkills({
      applicationId: 7,
      skills: [{ id: "plan" }, { id: "verify" }],
    });
    expect(
      requests.map(({ method, path, body }) => [method, path, body])
    ).toEqual([
      ["PUT", "/hub/archetypes/3/skills", { skills: [{ name: "plan" }] }],
      ["PUT", "/hub/archetypes/3/targetprofiles/11/skills", { skills: [] }],
      [
        "PUT",
        "/hub/applications/7/skills",
        { skills: [{ name: "plan" }, { name: "verify" }] },
      ],
    ]);
  });
});
