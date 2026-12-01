import { AxiosError } from "axios";

import type {
  Agent,
  AgentRequest,
  MigrationPlanRequest,
  ModelProjection,
  PlanRun,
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

const t = ((key: string) => key) as never;

/** A plan run whose one stage awaits a decision on each application. */
const awaitingRun = (id: string, applicationIds: number[]): PlanRun => ({
  id,
  name: `Run ${id}`,
  planId: "plan-1",
  planName: "Plan",
  applications: applicationIds.map((applicationId) => ({
    id: applicationId,
    name: `app-${applicationId}`,
  })),
  status: "AwaitingApproval",
  targetBranch: "main",
  startedAt: "2026-11-10T10:00:00Z",
  stageRuns: [
    {
      stageId: "4",
      name: "Review",
      agent: { id: "7", name: "Code Migrator" },
      instructions: "",
      requiresApproval: true,
      order: 0,
      status: "AwaitingApproval",
      startedAt: "2026-11-10T10:00:00Z",
      awaitingSince: "2026-11-10T10:05:00Z",
    },
  ],
});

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

// With its own SKILL.md frontmatter, the content is written as is.
const quarkusRequest: SkillRequest = {
  name: "Java EE to Quarkus",
  description: "",
  sourceType: "inline",
  content:
    "---\nname: java-ee-to-quarkus\ndescription: Use CDI.\n---\nUse CDI.",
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
    const plan: MigrationPlanRequest = {
      name: "Plan",
      description: "Moves it.",
      stages: [
        {
          name: "Migrate",
          agent: { id: "7" },
          instructions: "Go.",
          requiresApproval: false,
        },
      ],
    };
    // The created plan, named as the client named it.
    expect(await createMigrationPlan(plan)).toMatchObject({
      name: "Plan",
      description: "Moves it.",
      stages: [{ name: "Migrate", agent: { id: "7" } }],
    });
    expect(plans.create).toEqual([plan]);

    // Setting the default answers 204, so the call resolves to nothing.
    stubAgentic(server, { models: [claude] });
    const models = recordAgenticWrites(server, "models", {
      setDefault: defaultReply,
    });
    await expect(setDefaultModel("3")).resolves.toBeUndefined();
    expect(models.setDefault).toEqual(["3"]);

    // One entry per workflow run, each as it was started.
    const migrations = recordAgenticWrites(server, "applicationMigrations", {
      start: defaultReply,
    });
    const { planRuns } = await startApplicationMigrations(
      {
        applicationIds: [5, 6],
        planSelection: "single",
        planId: "plan-1",
        targetBranch: "main",
      },
      t
    );
    expect(planRuns).toEqual([
      {
        id: migrations.start[0].planRunId,
        name: migrations.start[0].planRunId,
      },
    ]);
    expect(migrations.start).toEqual([
      expect.objectContaining({
        workflowRef: "plan-1",
        applicationId: 5,
        targetBranch: "main",
      }),
      expect.objectContaining({
        planRunId: migrations.start[0].planRunId,
        applicationId: 6,
      }),
    ]);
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

    // A decision on each application's workflow run, rebuilt into one.
    stubAgentic(server, {
      planRuns: [awaitingRun("2", [5, 6]), awaitingRun("3", [8])],
    });
    const runs = recordAgenticWrites(server, "planRuns", {
      approve: defaultReply,
    });
    await approveStageRun({ runId: "2", stageId: "4" }, t);
    expect(runs.approve).toEqual([{ runId: "2", stageId: "4" }]);

    const migrations = recordAgenticWrites(server, "applicationMigrations", {
      decide: defaultReply,
      start: ({ applicationId }) =>
        applicationId === 9 ? { displayName: "Wave 1" } : undefined,
    });
    await resolveApplicationMigrationRequest(
      { applicationId: 8, decision: "reject" },
      t
    );
    expect(migrations.decide).toEqual([
      { applicationId: 8, decision: "reject" },
    ]);
    // A start reply names the plan run as the Hub names it.
    expect(
      await startApplicationMigrations(
        {
          applicationIds: [9],
          planSelection: "single",
          planId: "plan-1",
          targetBranch: "main",
        },
        t
      )
    ).toMatchObject({ planRuns: [{ name: "Wave 1" }] });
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
