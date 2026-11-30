import { AxiosError } from "axios";

import type {
  Agent,
  AgentRequest,
  MigrationPlanRequest,
  ModelProjection,
  Skill,
  SkillRequest,
} from "@app/agentic";
import {
  approveStageRun,
  assignPlanToTargetProfile,
  createMigrationPlan,
  createSkill,
  deleteAgent,
  resolveApplicationMigrationRequest,
  setDefaultModel,
  startApplicationMigrations,
  updateAgent,
  updateApplicationSkills,
  updateArchetypeSkills,
  updateSkillCollectionAgents,
  updateSkillCollectionMemberships,
  updateTargetProfileSkills,
} from "@app/api/rest/agentic";
import { server } from "@mocks/server";

import {
  agenticError,
  assertNoUnexpectedAgenticWrites,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from ".";

const statusOf = async (request: Promise<unknown>) => {
  try {
    await request;
    return 200;
  } catch (error) {
    return (error as AxiosError).response?.status;
  }
};

const messageOf = async (request: Promise<unknown>) => {
  try {
    await request;
    return undefined;
  } catch (error) {
    return (error as AxiosError<{ message?: string }>).response?.data?.message;
  }
};

const codeMigrator: AgentRequest = {
  name: "Code Migrator",
  description: "",
  model: { id: "1" },
  skills: [],
  skillCollections: [],
  prompt: "",
  capabilities: [],
  parameters: [],
};

const claude: ModelProjection = {
  id: "3",
  name: "Claude",
  description: "",
  provider: { id: "anthropic", name: "anthropic" },
  model: "claude-sonnet-4-6",
  endpoint: "https://api.anthropic.com",
  verificationStatus: "verified",
  isOrganizationDefault: false,
};

const quarkus: Skill = {
  id: "java-ee-to-quarkus",
  name: "Java EE to Quarkus",
  description: "",
  sourceType: "inline",
  content: "Use CDI.",
};

const quarkusRequest: SkillRequest = {
  name: "Java EE to Quarkus",
  description: "",
  sourceType: "inline",
  content: "Use CDI.",
};

const migrator: Agent = {
  id: "7",
  name: "Code Migrator",
  description: "",
  model: { id: "3", name: "Claude" },
  skills: [],
  skillCollections: [],
  prompt: "",
  capabilities: [],
  parameters: [],
};

describe("recordAgenticWrites", () => {
  it("records the domain payloads and answers the defaults", async () => {
    const writes = recordAgenticWrites(server, "agents", {
      update: defaultReply,
      delete: defaultReply,
    });
    await updateAgent({ ...codeMigrator, id: "7" });
    await deleteAgent("7");
    expect(writes.update).toEqual([{ ...codeMigrator, id: "7" }]);
    expect(writes.delete).toEqual(["7"]);
    expect(writes.create).toEqual([]);

    const plans = recordAgenticWrites(server, "plans", {
      create: defaultReply,
    });
    const plan = { name: "Plan" } as MigrationPlanRequest;
    expect(await createMigrationPlan(plan)).toEqual({
      id: "created-1",
      name: "Plan",
    });
    expect(plans.create).toEqual([plan]);

    // Setting the default answers 204, so the call resolves to nothing.
    stubAgentic(server, { models: [claude] });
    const models = recordAgenticWrites(server, "models", {
      setDefault: defaultReply,
    });
    await expect(setDefaultModel("3")).resolves.toBeUndefined();
    expect(models.setDefault).toEqual(["3"]);

    recordAgenticWrites(server, "applicationMigrations", {
      start: defaultReply,
    });
    expect(
      await startApplicationMigrations({ applications: [] } as never)
    ).toEqual({ planRuns: [] });
  });

  it("decodes every sub-resource write into the payload the app passed", async () => {
    // One PUT per changed collection, rebuilt into the one payload.
    stubAgentic(server, {
      skills: [{ ...quarkus, id: "13" }],
      skillCollections: [
        { id: "2", name: "Java", description: "", skills: [] },
        { id: "3", name: "Web", description: "", skills: [] },
        {
          id: "4",
          name: "Old",
          description: "",
          skills: [
            { id: "13", name: "Quarkus" },
            { id: "14", name: "Spring" },
          ],
        },
      ],
      agents: [
        { ...migrator, id: "7" },
        { ...migrator, id: "8", name: "Proposer" },
      ],
    });
    const skills = recordAgenticWrites(server, "skills", {
      setCollections: defaultReply,
    });
    await updateSkillCollectionMemberships({
      skillId: "13",
      collections: [{ id: "3" }, { id: "2" }],
    });
    expect(skills.setCollections).toEqual([
      { skillId: "13", collections: [{ id: "2" }, { id: "3" }] },
    ]);

    const collections = recordAgenticWrites(server, "skillCollections", {
      setAgents: defaultReply,
    });
    await updateSkillCollectionAgents({
      collectionId: "2",
      agents: [{ id: "7" }, { id: "8" }],
    });
    expect(collections.setAgents).toEqual([
      { collectionId: "2", agents: [{ id: "7" }, { id: "8" }] },
    ]);

    const associations = recordAgenticWrites(server, "skillAssociations", {
      archetype: defaultReply,
      targetProfile: defaultReply,
      application: defaultReply,
    });
    await updateArchetypeSkills({ archetypeId: 4, skills: [{ id: "13" }] });
    await updateTargetProfileSkills({
      archetypeId: 4,
      targetProfileId: 11,
      skills: [{ id: "13" }],
    });
    await updateApplicationSkills({ applicationId: 5, skills: [] });
    expect(associations).toEqual({
      archetype: [{ archetypeId: 4, skills: [{ id: "13" }] }],
      targetProfile: [
        { archetypeId: 4, targetProfileId: 11, skills: [{ id: "13" }] },
      ],
      application: [{ applicationId: 5, skills: [] }],
    });

    const plans = recordAgenticWrites(server, "plans", {
      assign: defaultReply,
    });
    await assignPlanToTargetProfile({
      archetypeId: 4,
      targetProfileId: 11,
      planId: "1",
    });
    expect(plans.assign).toEqual([
      { archetypeId: 4, targetProfileId: 11, planId: "1" },
    ]);

    const runs = recordAgenticWrites(server, "planRuns", {
      approve: ({ runId }) => ({ id: runId, stageRuns: [] }) as never,
    });
    expect(await approveStageRun({ runId: "2", stageId: "4" })).toEqual({
      id: "2",
      stageRuns: [],
    });
    expect(runs.approve).toEqual([{ runId: "2", stageId: "4" }]);

    const migrations = recordAgenticWrites(server, "applicationMigrations", {
      decide: defaultReply,
    });
    await resolveApplicationMigrationRequest({
      applicationId: 5,
      decision: "reject",
    });
    expect(migrations.decide).toEqual([
      { applicationId: 5, decision: "reject" },
    ]);
  });

  it("answers the replies given and records failed writes too", async () => {
    let isConflict = true;
    const writes = recordAgenticWrites(server, "agents", {
      delete: () => (isConflict ? agenticError(409, "In use.") : undefined),
    });
    expect(await messageOf(deleteAgent("7"))).toBe("In use.");
    isConflict = false;
    expect(await statusOf(deleteAgent("7"))).toBe(200);
    expect(writes.delete).toEqual(["7", "7"]);
  });

  it("answers a create with the created resource, named as the Hub names it", async () => {
    const writes = recordAgenticWrites(server, "skills", {
      create: defaultReply,
    });
    const request = { ...quarkusRequest, associations: [] };
    expect(await createSkill(request)).toMatchObject({
      id: "java-ee-to-quarkus",
      name: "Java EE to Quarkus",
    });
    expect(writes.create).toEqual([request]);
  });

  it("fills the associations a Skill save sends after it into its payload", async () => {
    stubAgentic(server, {
      agents: [
        { ...migrator, id: "7" },
        { ...migrator, id: "8", name: "Proposer" },
      ],
    });
    const writes = recordAgenticWrites(server, "skills", {
      create: defaultReply,
    });
    await createSkill({
      ...quarkusRequest,
      associations: [
        { scope: "agent", resource: { id: "8" } },
        { scope: "agent", resource: { id: "7" } },
        { scope: "archetype", resource: { id: 4 } },
      ],
    });
    expect(writes.create).toEqual([
      {
        ...quarkusRequest,
        associations: [
          { scope: "agent", resource: { id: "7" } },
          { scope: "agent", resource: { id: "8" } },
          { scope: "archetype", resource: { id: 4 } },
        ],
      },
    ]);
  });

  it("fails a write the test did not expect and names it when the test ends", async () => {
    const writes = recordAgenticWrites(server, "skills", {
      update: defaultReply,
    });
    const skill = { ...quarkusRequest, name: "Duplicate" };
    expect(await statusOf(createSkill(skill))).toBe(500);
    expect(writes.create).toEqual([skill]);
    expect(() => assertNoUnexpectedAgenticWrites()).toThrow(
      /skills\.create \{"name":"Duplicate",/
    );
    // Reported once: the check after this test passes.
    expect(() => assertNoUnexpectedAgenticWrites()).not.toThrow();
  });

  it("leaves a write to a group no test records unanswered", async () => {
    const error = await deleteAgent("7").catch((caught: AxiosError) => caught);
    expect(error).toBeInstanceOf(AxiosError);
    expect((error as AxiosError).response).toBeUndefined();
  });
});
