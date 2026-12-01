import type { SkillAttachment } from "@app/api/agentic/proposed";
import { withCapabilities } from "@app/test-config/capabilities";

import {
  controllerObject,
  hubReply,
  serveHub,
  writesOf,
} from "./__fixtures__/hub-server";
import { getAgents } from "./agents";
import {
  createSkill,
  getAgentSkillUses,
  getSkillById,
  getSkillPlans,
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
/** The plan Agent as a user's own: no operator label. */
const customPlanAgent = {
  metadata: { name: "custom-plan-agent" },
  spec: planAgent.spec,
};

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

  it("reads the skills and collections of every Agent, the unlisted ones too, for delete checks", async () => {
    // An Agent applied with kubectl (no managed label) uses skills too, and
    // the Hub deletes a skill or collection it names.
    const gitopsAgent = {
      metadata: { name: "gitops-agent" },
      spec: {
        image: "agent",
        skillCards: [{ ref: "plan" }],
        skillCollections: [{ ref: "java-migration-skills" }],
      },
    };
    const listedAgent = {
      metadata: {
        name: "listed-agent",
        labels: { "konveyor.io/managed": "true" },
      },
      spec: { image: "agent", skillCards: [{ ref: "javaee-to-quarkus" }] },
    };
    const requests = serveHub({
      [`GET ${HUB}/agents`]: [gitopsAgent, listedAgent],
    });
    expect(await getAgentSkillUses()).toEqual([
      {
        id: "gitops-agent",
        name: "gitops-agent",
        skillIds: ["plan"],
        collectionIds: ["java-migration-skills"],
        isListed: false,
      },
      {
        id: "listed-agent",
        name: "listed-agent",
        skillIds: ["javaee-to-quarkus"],
        collectionIds: [],
        isListed: true,
      },
    ]);
    expect(
      requests.find(({ path }) => path === `${HUB}/agents`)?.query
    ).toEqual("");
  });

  it("reads no attachments while Hub-scope skills are off", async () => {
    withCapabilities({ hubScopeSkills: false });
    const requests = serveHub(routes);
    const skill = await getSkillById("plan");
    expect(skill.associations).toEqual([
      {
        scope: "agent",
        resource: { id: "migration-plan-agent", name: "migration-plan-agent" },
      },
    ]);
    expect(requests.map(({ path }) => path)).not.toContain(
      `${HUB}/skillattachments`
    );
  });

  it("lists Skills without associations when a joined list cannot be read", async () => {
    serveHub({
      ...routes,
      [`GET ${HUB}/agents`]: hubReply(403, { error: "forbidden" }),
    });
    const [plan] = await getSkills();
    expect(plan.id).toBe("plan");
    // Partial associations would read as "used by fewer"; none are shown.
    expect(plan.associations).toBeUndefined();
  });

  it("reads the Agents list once for Skills and Agents loaded together", async () => {
    const requests = serveHub(routes);
    await Promise.all([getSkills(), getAgents()]);
    expect(
      requests.filter(({ path }) => path === `${HUB}/agents`)
    ).toHaveLength(1);
  });

  it("creates a card named by its SKILL.md and writes its associations", async () => {
    const requests = serveHub(routes);
    const skill = await createSkill({
      name: "Spring Boot 3",
      description: "",
      sourceType: "inline",
      content: "---\nname: spring-boot-3\ndescription: d\n---\n# Steps",
      associations: [
        { scope: "agent", resource: { id: "migration-agent" } },
        { scope: "application", resource: { id: 7 } },
      ],
    });
    expect(skill.id).toBe("spring-boot-3");
    expect(writesOf(requests)).toEqual([
      `POST ${HUB}/skills`,
      `PUT ${HUB}/agents/migration-agent`,
      `PUT ${HUB}/skills/spring-boot-3/attachments`,
    ]);
    const [post, agentPut, attachmentsPut] = requests.filter(
      ({ method }) => method !== "GET"
    );
    expect(post.body).toMatchObject({
      metadata: { name: "spring-boot-3" },
      spec: { displayName: "Spring Boot 3" },
    });
    expect(agentPut.body).toEqual({
      metadata: { name: "migration-agent" },
      spec: {
        ...exampleAgent.spec,
        skillCards: [{ ref: "javaee-to-quarkus" }, { ref: "spring-boot-3" }],
      },
    });
    expect(attachmentsPut.body).toEqual({
      attachments: [{ scope: "application", resource: { id: 7 } }],
    });
  });

  it("adds SKILL.md frontmatter to inline content without one, named after the card", async () => {
    const requests = serveHub(routes);
    await createSkill({
      name: "Spring Boot 3",
      description: "",
      sourceType: "inline",
      content: "# Steps",
    });
    await updateSkill({
      id: "plan",
      name: "Plan",
      description: "Plans the migration.",
      sourceType: "inline",
      content: "# Plan",
    });
    const [post, put] = requests.filter(({ method }) => method !== "GET");
    // The controller refuses inline content without it: the card would
    // never be Ready. Without a description, the name describes it.
    expect(post.body).toMatchObject({
      metadata: { name: "spring-boot-3" },
      spec: {
        inline:
          '---\nname: "spring-boot-3"\ndescription: "Spring Boot 3"\n---\n\n# Steps',
      },
    });
    expect(put.body).toMatchObject({
      metadata: { name: "plan" },
      spec: {
        inline:
          '---\nname: "plan"\ndescription: "Plans the migration."\n---\n\n# Plan',
      },
    });
  });

  it("refuses Hub-scope associations the Hub cannot store, before any write", async () => {
    withCapabilities({ hubScopeSkills: false });
    const requests = serveHub(routes);
    await expect(
      createSkill({
        name: "New",
        description: "",
        sourceType: "inline",
        content: "---\nname: new-skill\ndescription: d\n---\n",
        associations: [{ scope: "archetype", resource: { id: 3 } }],
      })
    ).rejects.toThrow("not available on this Hub");
    expect(writesOf(requests)).toEqual([]);
  });

  it("updates a card over its current spec and moves Agent associations", async () => {
    withCapabilities({ hubScopeSkills: false });
    const requests = serveHub({
      ...routes,
      [`GET ${HUB}/agents`]: [customPlanAgent, exampleAgent],
    });
    await updateSkill({
      ...planUpdate,
      name: "Plan (v2)",
      associations: [{ scope: "agent", resource: { id: "migration-agent" } }],
    });
    expect(writesOf(requests)).toEqual([
      `PUT ${HUB}/skills/plan`,
      `PUT ${HUB}/agents/custom-plan-agent`,
      `PUT ${HUB}/agents/migration-agent`,
    ]);
    const [cardPut, removed, added] = requests
      .filter(({ method }) => method === "PUT")
      .map(({ body }) => body);
    expect(cardPut).toEqual({
      metadata: { name: "plan" },
      spec: { ...planCard.spec, displayName: "Plan (v2)" },
    });
    expect(removed).toMatchObject({
      spec: { skillCards: [], execution: planAgent.spec.execution },
    });
    expect(added).toMatchObject({
      spec: {
        skillCards: [{ ref: "javaee-to-quarkus" }, { ref: "plan" }],
      },
    });
  });

  it("refuses unknown and operator-managed Agents, before any write", async () => {
    const requests = serveHub(routes);
    const managed =
      "migration-plan-agent is managed by Konveyor and cannot be changed here.";
    // The operator reverts its Agents' specs: no skill is added to one...
    await expect(
      createSkill({
        name: "Spring Boot 3",
        description: "",
        sourceType: "inline",
        content: "---\nname: spring-boot-3\ndescription: d\n---\n",
        associations: [
          { scope: "agent", resource: { id: "migration-plan-agent" } },
        ],
      })
    ).rejects.toThrow(managed);
    // ...or removed from one.
    await expect(
      updateSkill({ ...planUpdate, associations: [] })
    ).rejects.toThrow(managed);
    await expect(
      updateSkill({
        ...planUpdate,
        associations: [
          { scope: "agent", resource: { id: "migration-plan-agent" } },
          { scope: "agent", resource: { id: "missing" } },
        ],
      })
    ).rejects.toThrow("Agents not found: missing.");
    expect(writesOf(requests)).toEqual([]);
  });

  it("leaves an operator-managed Agent alone when its skills do not change", async () => {
    withCapabilities({ hubScopeSkills: false });
    const requests = serveHub(routes);
    await updateSkill({
      ...planUpdate,
      associations: [
        { scope: "agent", resource: { id: "migration-plan-agent" } },
      ],
    });
    expect(writesOf(requests)).toEqual([`PUT ${HUB}/skills/plan`]);
  });

  it("places a name clash on the field the card's name came from", async () => {
    serveHub({
      ...routes,
      [`POST ${HUB}/skills`]: hubReply(500, {
        error: 'skillcards.konveyor.io "plan" already exists',
      }),
    });
    // Inline content names the card with its SKILL.md `name`.
    await expect(
      createSkill({
        name: "Planning",
        description: "",
        sourceType: "inline",
        content: "---\nname: plan\ndescription: d\n---\n",
      })
    ).rejects.toMatchObject({
      agenticReason: "AlreadyExists",
      field: "content",
    });
    // Otherwise the name is the display name's slug.
    await expect(
      createSkill({
        name: "Plan",
        description: "",
        sourceType: "git",
        repoUrl: "https://example.com/skills.git",
      })
    ).rejects.toMatchObject({ agenticReason: "AlreadyExists", field: "name" });
  });

  it("creates a card without changing the Agents that already name it", async () => {
    withCapabilities({ hubScopeSkills: false });
    // The operator's plan Agent and a user's own both name "plan".
    const agents = [planAgent, customPlanAgent, exampleAgent];
    const plan = {
      name: "Plan",
      description: "",
      sourceType: "git" as const,
      repoUrl: "https://example.com/skills.git",
    };
    // The card exists: the POST goes out and the Hub's AlreadyExists comes
    // back on the field the name came from.
    let requests = serveHub({
      ...routes,
      [`GET ${HUB}/agents`]: agents,
      [`POST ${HUB}/skills`]: hubReply(500, {
        error: 'skillcards.konveyor.io "plan" already exists',
      }),
    });
    await expect(
      createSkill({ ...plan, associations: [] })
    ).rejects.toMatchObject({ agenticReason: "AlreadyExists", field: "name" });
    expect(writesOf(requests)).toEqual([`POST ${HUB}/skills`]);

    // The card was deleted and the Agents still name it: the new card joins
    // only the Agents selected.
    requests = serveHub({ ...routes, [`GET ${HUB}/agents`]: agents });
    await createSkill({
      ...plan,
      associations: [{ scope: "agent", resource: { id: "migration-agent" } }],
    });
    expect(writesOf(requests)).toEqual([
      `POST ${HUB}/skills`,
      `PUT ${HUB}/agents/migration-agent`,
    ]);

    // Selecting an operator-managed Agent is still refused before any write.
    requests = serveHub({ ...routes, [`GET ${HUB}/agents`]: agents });
    await expect(
      createSkill({
        ...plan,
        name: "Spring Boot 3",
        associations: [
          { scope: "agent", resource: { id: "migration-plan-agent" } },
        ],
      })
    ).rejects.toThrow(
      "migration-plan-agent is managed by Konveyor and cannot be changed here."
    );
    expect(writesOf(requests)).toEqual([]);
  });

  it("leaves every association as it is when none are given, and removes them all for none", async () => {
    const own = [customPlanAgent, exampleAgent];
    const agentRequests = (requests: { path: string }[]) =>
      requests.filter(({ path }) => path.startsWith(`${HUB}/agents`));
    // Not known (the Agents could not be read): nothing is read or written
    // but the card.
    let requests = serveHub({ ...routes, [`GET ${HUB}/agents`]: own });
    await updateSkill({ ...planUpdate, associations: undefined });
    await createSkill({
      name: "Spring Boot 3",
      description: "",
      sourceType: "git",
      repoUrl: "https://example.com/skills.git",
    });
    expect(agentRequests(requests)).toEqual([]);
    expect(writesOf(requests)).toEqual([
      `PUT ${HUB}/skills/plan`,
      `POST ${HUB}/skills`,
    ]);

    // None: the card leaves its Agent and its Hub scopes.
    requests = serveHub({ ...routes, [`GET ${HUB}/agents`]: own });
    await updateSkill({ ...planUpdate, associations: [] });
    expect(writesOf(requests)).toEqual([
      `PUT ${HUB}/skills/plan`,
      `PUT ${HUB}/agents/custom-plan-agent`,
      `PUT ${HUB}/skills/plan/attachments`,
    ]);
    expect(requests.at(-1)?.body).toEqual({ attachments: [] });
  });

  it("names the request field of a Hub validation error", async () => {
    serveHub({
      ...routes,
      [`PUT ${HUB}/skills/plan`]: hubReply(500, {
        error:
          'SkillCard.konveyor.io "plan" is invalid: spec.source: Invalid value: "x": must be a URL',
      }),
    });
    await expect(
      updateSkill({
        id: "plan",
        name: "Plan",
        description: "",
        sourceType: "git",
        repoUrl: "x",
      })
    ).rejects.toMatchObject({
      agenticReason: "Invalid",
      field: "repoUrl",
    });
  });

  it("reads the plans that use a Skill from its workflows", async () => {
    const plans = { skill: { id: "plan", name: "plan" }, plans: [] };
    serveHub({ [`GET ${HUB}/skills/plan/workflows`]: plans });
    await expect(getSkillPlans("plan")).resolves.toEqual(plans);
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
