/**
 * The agentic mock server must behave like a REST backend. These tests drive
 * it through the real REST client (`@app/api/rest/agentic`) over MSW, so they
 * also pin the client contract (typed data, 201/204, URL ids).
 */
import axios, { AxiosError, isAxiosError } from "axios";

import {
  Agent,
  ApplicationMigrationView,
  MigrationPlan,
  MigrationPlanRequest,
  ResolvePlanSkillsRequest,
} from "@app/agentic";
import {
  approveStageRun,
  assignPlanToTargetProfile,
  createAgent,
  createMigrationPlan,
  createSkill,
  createSkillCollection,
  deleteAgent,
  deleteMigrationPlan,
  deleteModel,
  deleteProvider,
  deleteSkill,
  deleteSkillCollection,
  getAgentById,
  getAgentTestRuns,
  getAgents,
  getApplicationMigrations,
  getMigrationPlanById,
  getMigrationPlans,
  getModels,
  getPlanRunById,
  getPlanRuns,
  getSkillById,
  getSkillCollectionById,
  getSkillPlans,
  getSkills,
  resolvePlanSkills,
  startAgentTestRun,
  startApplicationMigrations,
  updateAgent,
  updateMigrationPlan,
  updateModel,
  updateProvider,
  updateSkill,
} from "@app/api/rest/agentic";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
  pathOf,
} from "@app/api/rest/agentic/paths";
import { withCapabilities } from "@app/test-config/capabilities";
import { server } from "@mocks/server";

import handlers from "./crd/handlers";
import { db, resetAgenticDb } from "./db";
import { resetExecutionWorld, runsUsingPlan } from "./execution";
import { MockScenario, setMockWorld } from "./mock-world";

const statusOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (error) {
    if (isAxiosError(error)) return error.response?.status;
    throw error;
  }
};

/** The error message, `{ error }` as the Hub answers it. */
const messageOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return "";
  } catch (error) {
    return (
      (error as AxiosError<{ error?: string }>).response?.data?.error ?? ""
    );
  }
};

/** The translation the REST client words its own refusals with. */
const t = (key: string) => key;

const setScenario = (scenario: MockScenario, stage = 1) =>
  setMockWorld({ scenario, stage });

beforeEach(() => {
  server.use(...handlers);
  resetAgenticDb();
  resetExecutionWorld();
  setScenario("configured");
});

describe("REST semantics", () => {
  it("returns 404 for unknown names on every detail route, and 204 for a delete", async () => {
    expect(await statusOf(getSkillById("9999"))).toBe(404);
    expect(await statusOf(getAgentById("9999"))).toBe(404);
    expect(await statusOf(getSkillCollectionById("9999"))).toBe(404);
    expect(await statusOf(getMigrationPlanById("9999"))).toBe(404);
    expect(await statusOf(getPlanRunById("9999"))).toBe(404);
    expect(
      await statusOf(
        updateSkill({
          id: "9999",
          name: "Nope",
          description: "",
          sourceType: "inline",
        })
      )
    ).toBe(404);
    // As on the Hub, deleting what is not there succeeds.
    expect(await statusOf(deleteAgent("9999"))).toBe(200);
  });

  it("names a created resource after its display name and answers 201 with it", async () => {
    const skill = await createSkill({
      name: "Brand new skill",
      description: "",
      sourceType: "inline",
      content: "# Hi",
    });
    expect(skill.id).toBe("brand-new-skill");
    expect(skill.createTime).toBeDefined();
    expect((await getSkillById(skill.id)).name).toBe("Brand new skill");
  });

  it("accepts and validates a skill's load policy", async () => {
    const base = {
      description: "",
      sourceType: "inline" as const,
      content: "# Hi",
    };
    const rule = await createSkill({
      ...base,
      name: "House rule",
      loadPolicy: "rule",
    });
    expect((await getSkillById(rule.id)).loadPolicy).toBe("rule");
    // Absent on create: "skill", the CRD default.
    const plain = await createSkill({ ...base, name: "Plain skill" });
    expect((await getSkillById(plain.id)).loadPolicy).toBe("skill");
    // Absent on update keeps the stored policy; a value replaces it.
    await updateSkill({ ...base, id: rule.id, name: "House rule" });
    expect((await getSkillById(rule.id)).loadPolicy).toBe("rule");
    await updateSkill({
      ...base,
      id: rule.id,
      name: "House rule",
      loadPolicy: "skill",
    });
    expect((await getSkillById(rule.id)).loadPolicy).toBe("skill");
    const before = await getSkills();
    expect(
      await messageOf(
        axios.post(H.skills, {
          metadata: { name: "bad-policy" },
          spec: { displayName: "Bad policy", inline: "# Hi", type: "always" },
        })
      )
    ).toBe('loadPolicy must be "rule" or "skill".');
    expect(
      await statusOf(
        axios.put(`${H.skills}/${rule.id}`, {
          spec: { displayName: "House rule", inline: "# Hi", type: 1 },
        })
      )
    ).toBe(400);
    expect(await getSkills()).toEqual(before);
  });

  it("uses the URL name, never the body's metadata", async () => {
    const before = await getSkills();
    // A client bug sending another resource's name must not matter: a PUT
    // copies only the spec.
    await axios.put(`${H.skills}/1`, {
      metadata: { name: "2" },
      spec: { displayName: "Renamed skill one", inline: "" },
    });
    const after = await getSkills();
    expect(after).toHaveLength(before.length);
    expect(after.find((s) => s.id === "1")?.name).toBe("Renamed skill one");
    expect(after.find((s) => s.id === "2")?.name).toBe(
      before.find((s) => s.id === "2")?.name
    );
  });

  it("rejects invalid payloads with 400 and saves nothing", async () => {
    const skillsBefore = (await getSkills()).length;
    const agentsBefore = (await getAgents()).length;
    // The decoder is strict, as the Hub's.
    expect(
      await messageOf(
        axios.post(H.skills, {
          metadata: { name: "unknown-field" },
          spec: { displayName: "Unknown field", colour: "red" },
        })
      )
    ).toBe('json: unknown field "colour"');
    // Valid except for one unknown Skill reference: nothing is stored. (The
    // mock checks references; a Hub stores them as given.)
    expect(
      await statusOf(
        createAgent({
          name: "Half valid agent",
          description: "",
          model: { id: "1" },
          skills: [{ id: "1" }, { id: "9999" }],
          skillCollections: [],
          prompt: "",
          capabilities: [],
          parameters: [],
        })
      )
    ).toBe(400);
    expect(await getSkills()).toHaveLength(skillsBefore);
    expect(await getAgents()).toHaveLength(agentsBefore);
    // A workflow run with a field the Hub does not know starts nothing.
    const runsBefore = (await getPlanRuns()).length;
    expect(
      await messageOf(
        axios.post(H.workflowRuns, {
          metadata: {
            name: "strict-1",
            labels: { "konveyor.io/planrun": "strict" },
          },
          spec: { workflowRef: "1", priority: "high" },
        })
      )
    ).toBe('json: unknown field "priority"');
    expect(await getPlanRuns()).toHaveLength(runsBefore);
  });

  it("refuses a taken name or display name with a 500, as Kubernetes does", async () => {
    const request = { description: "", skills: [{ id: "1" }] };
    await createSkillCollection({ ...request, name: "Fresh pack" });
    // The resource name is taken: AlreadyExists.
    expect(
      await messageOf(createSkillCollection({ ...request, name: "Fresh pack" }))
    ).toBe('skillcollections.konveyor.io "fresh-pack" already exists');
    // A display name another collection shows: the mock refuses it too.
    const taken = createSkillCollection({
      ...request,
      name: "security AND compliance",
    });
    expect(await statusOf(taken)).toBe(500);
    expect(
      await messageOf(
        createSkillCollection({ ...request, name: "security AND compliance" })
      )
    ).toMatch(/already exists/);
  });
});

describe("referential integrity", () => {
  // The Hub has no in-use protection: Kubernetes deletes a referenced object
  // and the references stay. The pages' usage checks guard deletes.
  it("deletes referenced entities as the Hub does, and keeps the references", async () => {
    const references = {
      // Skill 15 is used by agent Build Validator.
      skill: () =>
        db.agents.some(({ skills }) => skills.some(({ id }) => id === "15")),
      // Model 4 (Llama) is used by agents.
      model: () => db.agents.some(({ model }) => model.id === "4"),
      // Provider 1 is used by models.
      provider: () => db.models.some(({ provider }) => provider.id === "1"),
      // Agent 1 is used by Plan stages.
      agent: () =>
        db.plans.some(({ stages }) =>
          stages.some(({ agent }) => agent.id === "1")
        ),
    };
    Object.values(references).forEach((holds) => expect(holds()).toBe(true));
    await deleteSkill("15");
    await deleteModel("4");
    await deleteProvider("1");
    await deleteAgent("1");
    expect(db.skills.some(({ id }) => id === "15")).toBe(false);
    expect(db.models.some(({ id }) => id === "4")).toBe(false);
    expect(db.providers.some(({ id }) => id === "1")).toBe(false);
    expect(db.agents.some(({ id }) => id === "1")).toBe(false);
    Object.values(references).forEach((holds) => expect(holds()).toBe(true));
    // Plan 1 is used by plan runs and target profile 11: they keep it.
    const runs = runsUsingPlan("1").length;
    expect(runs).toBeGreaterThan(0);
    await deleteMigrationPlan("1");
    expect(db.plans.some(({ id }) => id === "1")).toBe(false);
    expect(runsUsingPlan("1")).toHaveLength(runs);
    expect(db.targetProfilePlans[11]).toBe("1");
  });

  it("deletes a Skill that is a collection member; the collection keeps its entry", async () => {
    const skill = await createSkill({
      name: "Collected skill",
      description: "",
      sourceType: "inline",
    });
    const collection = await createSkillCollection({
      name: "Holds one",
      description: "",
      skills: [{ id: skill.id }],
    });
    await deleteSkill(skill.id);
    expect(
      db.skillCollections
        .find(({ id }) => id === collection.id)
        ?.skills.map(({ id }) => id)
    ).toEqual([skill.id]);
  });

  it("deletes an Agent with its Skill links; Agents keep a deleted collection's ref", async () => {
    // Test Runner (agent 4) is not used by any Plan; its skill links go with it.
    await deleteAgent("4");
    const skill6 = await getSkillById("6");
    expect(
      skill6.associations?.some(
        (a) => a.scope === "agent" && a.resource.id === "4"
      )
    ).toBe(false);
    const usesCollection = (agents: Agent[]) =>
      agents.some((agent) =>
        (agent.skillCollections ?? []).some((c) => c.id === "1")
      );
    expect(usesCollection(await getAgents())).toBe(true);
    await deleteSkillCollection("1");
    expect(usesCollection(await getAgents())).toBe(true);
  });
});

describe("rename cascades (names are resolved by the server)", () => {
  it("reflects a Skill rename on agents and collections", async () => {
    // Build validation standards: on Build Validator and in a collection.
    const skill = await getSkillById("15");
    await updateSkill({
      id: "15",
      name: "Build validation RENAMED",
      description: skill.description,
      sourceType: skill.sourceType,
      imageRef: skill.imageRef,
      associations: skill.associations?.map((a) =>
        a.scope === "agent"
          ? { scope: a.scope, resource: { id: a.resource.id } }
          : { scope: a.scope, resource: { id: a.resource.id } }
      ),
    });
    const collection = await getSkillCollectionById("2");
    expect(collection.skills.map((s) => s.name)).toContain(
      "Build validation RENAMED"
    );
    const agent = await getAgentById("3");
    expect(agent.skills.map((s) => s.name)).toContain(
      "Build validation RENAMED"
    );
  });

  it("reflects Model, Provider and Agent renames everywhere", async () => {
    const llama = (await getModels()).find((m) => m.id === "4")!;
    await updateModel({
      id: "4",
      name: "Llama renamed",
      provider: { id: llama.provider.id },
      model: llama.model,
      credential: llama.credential ? { id: llama.credential.id } : undefined,
    });
    expect((await getAgentById("5")).model.name).toBe("Llama renamed");

    await updateProvider({
      id: "4",
      name: "Ollama renamed",
      providerType: "ollama",
      endpoint: "https://models.apps.example.com/v1",
    });
    expect((await getModels()).find((m) => m.id === "4")?.provider.name).toBe(
      "Ollama renamed"
    );

    const agent = await getAgentById("1");
    await updateAgent({
      id: "1",
      name: "Proposal Agent renamed",
      description: agent.description,
      model: { id: agent.model.id },
      skills: agent.skills.map(({ id }) => ({ id })),
      skillCollections: (agent.skillCollections ?? []).map(({ id }) => ({
        id,
      })),
      prompt: agent.prompt,
      capabilities: agent.capabilities,
      parameters: agent.parameters,
    });
    const plan = await getMigrationPlanById("1");
    expect(plan.stages[0].agent.name).toBe("Proposal Agent renamed");
    const run = await getPlanRunById("1");
    expect(run.stageRuns[0].agent.name).toBe("Proposal Agent renamed");
  });

  it("keeps an agent's skills when an unrelated field changes after a rename", async () => {
    const before = await getAgentById("2");
    await updateSkill({
      id: before.skills[0].id,
      name: "Some renamed skill",
      description: "",
      sourceType: "inline",
      associations: [{ scope: "agent", resource: { id: "2" } }],
    });
    const agent = await getAgentById("2");
    await updateAgent({
      id: "2",
      name: agent.name,
      description: "Unrelated change",
      model: { id: agent.model.id },
      skills: agent.skills.map(({ id }) => ({ id })),
      skillCollections: [],
      prompt: agent.prompt,
      capabilities: agent.capabilities,
      parameters: agent.parameters,
    });
    expect((await getAgentById("2")).skills).toHaveLength(before.skills.length);
  });
});

describe("agent test runs", () => {
  const request = {
    agentId: "2",
    applicationId: 5,
    task: "Apply the conversion patterns.",
  };

  it("stores added skills once each, with names resolved on read", async () => {
    const run = await startAgentTestRun({
      ...request,
      addedSkills: [{ id: "16" }, { id: "4" }, { id: "16" }],
    });
    expect(run.addedSkills).toEqual([
      { id: "16", name: "Spring Boot 3 upgrade" },
      { id: "4", name: "Quarkus best practices" },
    ]);
    await updateSkill({
      id: "16",
      name: "Spring Boot 3.x upgrade",
      description: "",
      sourceType: "inline",
    });
    const listed = (await getAgentTestRuns("2")).find((r) => r.id === run.id);
    expect(listed?.addedSkills?.[0]).toEqual({
      id: "16",
      name: "Spring Boot 3.x upgrade",
    });
    // Nothing is saved on the agent.
    expect((await getAgentById("2")).skills.map((s) => s.id)).toEqual(["14"]);
  });

  it("leaves addedSkills out when none are added", async () => {
    const run = await startAgentTestRun({ ...request, addedSkills: [] });
    expect(run).not.toHaveProperty("addedSkills");
    const plain = await startAgentTestRun(request);
    expect(plain).not.toHaveProperty("addedSkills");
  });

  it("400s malformed or unknown added skills", async () => {
    // Malformed skill cards, as an AgentRun carries the added skills.
    const post = (skillCards: unknown) =>
      messageOf(
        axios.post(H.agentRuns, {
          metadata: {
            name: "malformed-cards",
            labels: { "konveyor.io/application": "5" },
          },
          spec: { agentRef: "2", instructions: request.task, skillCards },
        })
      );
    expect(await post("16")).toMatch(/spec\.skillCards/);
    expect(await post([{ ref: 16 }])).toMatch(/spec\.skillCards/);
    expect(
      await messageOf(
        startAgentTestRun({ ...request, addedSkills: [{ id: "9999" }] })
      )
    ).toBe('Skill "9999" does not exist.');
    expect(
      await statusOf(
        startAgentTestRun({ ...request, addedSkills: [{ id: "9999" }] })
      )
    ).toBe(400);
  });
});

describe("plans", () => {
  it("keeps stage ids across edits and assigns new ids to new stages", async () => {
    const plan = await getMigrationPlanById("2");
    const ids = plan.stages.map((s) => s.id);
    await updateMigrationPlan({
      id: "2",
      name: plan.name,
      description: plan.description,
      stages: [
        ...plan.stages.map((s) => ({
          id: s.id,
          name: s.name,
          agent: { id: s.agent.id },
          instructions: s.instructions,
          requiresApproval: s.requiresApproval,
        })),
        {
          name: "Extra stage",
          agent: { id: "3" },
          instructions: "",
          requiresApproval: false,
        },
      ],
    });
    const after = await getMigrationPlanById("2");
    expect(after.stages.slice(0, 3).map((s) => s.id)).toEqual(ids);
    expect(ids).not.toContain(after.stages[3].id);
    // Existing runs keep their snapshot: same stages, same names.
    const run = await getPlanRunById("2");
    expect(run.stageRuns.map((s) => s.stageId)).toEqual(ids);
  });

  it("recomputes effective skills on the server", async () => {
    const created = await createMigrationPlan({
      name: "Copy of Java EE to Quarkus",
      description: "",
      stages: [
        {
          name: "Migrate",
          agent: { id: "2" },
          instructions: "",
          requiresApproval: false,
        },
      ],
    });
    // A read joins the migration paths; its runs are read apart.
    const read = await getMigrationPlanById(created.id);
    expect(read.migrationPaths).toEqual([]);
    expect(await getPlanRuns(created.id)).toEqual([]);
    // The preview with a target profile: it reaches every stage.
    const { everyStage } = await resolvePlanSkills({
      stages: created.stages.map(({ agent }) => ({ agent: { id: agent.id } })),
      targetProfiles: [{ id: 11 }],
    });
    expect(everyStage[0].skills.length).toBeGreaterThan(0);
  });

  it("assigns a Plan to one target profile, touching no other profile", async () => {
    await assignPlanToTargetProfile({
      archetypeId: 1,
      targetProfileId: 11,
      planId: "2",
    });
    const plans = await getMigrationPlans();
    const pathsOf = (id: string) =>
      plans.find((p) => p.id === id)?.migrationPaths;
    // Plan 1 loses the profile; Plan 2 now serves two archetypes, sorted by
    // archetype name.
    expect(pathsOf("1")).toEqual([]);
    expect(pathsOf("2")).toEqual([
      {
        archetype: { id: 1, name: "Java EE Application" },
        targetProfile: { id: 11, name: "Quarkus 3.x" },
      },
      {
        archetype: { id: 2, name: "Spring Boot Application" },
        targetProfile: { id: 21, name: "Quarkus 3.x" },
      },
    ]);
    // The other plans keep theirs.
    expect(pathsOf("5")?.map(({ targetProfile }) => targetProfile.id)).toEqual([
      31,
    ]);
    // A target profile of another archetype, or an unknown workflow: 404.
    expect(
      await statusOf(
        assignPlanToTargetProfile({
          archetypeId: 2,
          targetProfileId: 11,
          planId: "2",
        })
      )
    ).toBe(404);
    expect(
      await statusOf(
        assignPlanToTargetProfile({
          archetypeId: 1,
          targetProfileId: 11,
          planId: "9999",
        })
      )
    ).toBe(404);
  });

  it("deletes a Plan that target profiles use; they keep the reference", async () => {
    const created = await createMigrationPlan({
      name: "Shared plan",
      description: "",
      stages: [
        {
          name: "Only",
          agent: { id: "2" },
          instructions: "",
          requiresApproval: false,
        },
      ],
    });
    await assignPlanToTargetProfile({
      archetypeId: 2,
      targetProfileId: 21,
      planId: created.id,
    });
    await deleteMigrationPlan(created.id);
    expect(await statusOf(getMigrationPlanById(created.id))).toBe(404);
    expect(db.targetProfilePlans[21]).toBe(created.id);
  });
});

describe("plan skill review", () => {
  /** A saved Plan as the request the wizard would send for it. */
  const requestFor = (plan: MigrationPlan): MigrationPlanRequest => ({
    name: plan.name,
    description: plan.description,
    stages: plan.stages.map((stage) => ({
      id: stage.id,
      name: stage.name,
      agent: { id: stage.agent.id },
      instructions: stage.instructions,
      requiresApproval: stage.requiresApproval,
    })),
  });

  /**
   * A saved Plan as the preview request its pages send: the request plus
   * its target profiles (`migrationPaths`).
   */
  const previewFor = (plan: MigrationPlan): ResolvePlanSkillsRequest => ({
    ...requestFor(plan),
    targetProfiles: plan.migrationPaths?.map(({ targetProfile }) => ({
      id: targetProfile.id,
    })),
  });

  it("resolves a draft's skills per stage and for every stage", async () => {
    // A full MigrationPlanRequest is a valid resolve body.
    const plan = await getMigrationPlanById("5");
    const { stages, everyStage } = await resolvePlanSkills(previewFor(plan));
    const idsOf = (entries: { skill: { id: string } }[]) =>
      entries.map(({ skill }) => skill.id);
    // Each stage: its agent's skills, then its collections' skills.
    expect(
      stages.map((group) => [group.name, group.agent.name, idsOf(group.skills)])
    ).toEqual([
      ["Assess runtime", "Migration Proposal Agent", ["13"]],
      ["Upgrade Java", "Java Code Migrator", ["14", "1", "2", "3"]],
      ["Containerize", "Containerization Agent", ["8"]],
      ["Validate", "Build Validator", ["15", "6"]],
    ]);
    expect(stages[3].skills[0].from).toEqual([
      { kind: "agent", agent: { id: "3", name: "Build Validator" } },
      {
        kind: "collection",
        agent: { id: "3", name: "Build Validator" },
        collection: { id: "2", name: "OpenShift delivery checks" },
      },
    ]);
    // Every stage: the archetype of the plan's target profile, then the
    // profile.
    expect(everyStage).toHaveLength(1);
    expect(idsOf(everyStage[0].skills)).toEqual(["8", "14", "15", "7", "9"]);
    expect(everyStage[0].skills.find((e) => e.skill.id === "9")?.from).toEqual([
      {
        kind: "targetProfile",
        targetProfile: { id: 31, name: "Java 17 on OpenShift" },
        archetype: { id: 3, name: "Legacy Java Application" },
      },
    ]);

    // A collection skill names the agent and the collection.
    expect(
      stages[1].skills.find(({ skill }) => skill.id === "3")?.from
    ).toEqual([
      {
        kind: "collection",
        agent: { id: "9", name: "Java Code Migrator" },
        collection: { id: "1", name: "Java modernization foundation" },
      },
    ]);
    // The plan excludes nothing, and each group lists a skill once.
    [...stages, ...everyStage].forEach((group) => {
      const ids = idsOf(group.skills);
      expect(new Set(ids).size).toBe(ids.length);
      expect(group.skills.every(({ excluded }) => !excluded)).toBe(true);
    });
  });

  it("lists each origin once in a stage, and each stage on its own", async () => {
    const { stages } = await resolvePlanSkills({
      stages: [
        { agent: { id: "2" }, name: "First" },
        { agent: { id: "2" }, name: "Second" },
      ],
    });
    const migration = stages[0].skills.find(({ skill }) => skill.id === "14");
    expect(migration?.from).toEqual([
      { kind: "agent", agent: { id: "2", name: "Code Migrator" } },
    ]);
    expect(stages.map(({ order, name }) => [order, name])).toEqual([
      [1, "First"],
      [2, "Second"],
    ]);
    expect(stages[0].skills).toEqual(stages[1].skills);
  });

  it("is the resolution the application views read", async () => {
    // An application view resolves its plan's stages the same way, with
    // its own context instead of the plan's (Order Service: one path with a
    // plan, its default).
    const migrations = await getApplicationMigrations([4], t);
    const view = migrations[4];
    const plan = await getMigrationPlanById(view.plan!.id);
    const forApplication = await resolvePlanSkills({
      ...requestFor(plan),
      applications: [{ id: 4 }],
    });
    expect(view.skills?.stages).toEqual(
      forApplication.stages.map((group, index) => ({
        ...group,
        stageId: plan.stages[index].id,
      }))
    );
    expect(view.skills?.everyStage).toEqual(forApplication.everyStage);
  });

  it("resolves each application with the target profile its entry picks", async () => {
    const plan = await getMigrationPlanById("1");
    const profileSkills = async (
      targetProfile?: { id: number } | null
    ): Promise<string[]> => {
      const { everyStage } = await resolvePlanSkills({
        ...requestFor(plan),
        applications: [
          { id: 1, ...(targetProfile !== undefined ? { targetProfile } : {}) },
        ],
      });
      return everyStage[0].skills
        .filter(({ from }) =>
          from.some((origin) => origin.kind === "targetProfile")
        )
        .map(({ skill }) => skill.id);
    };
    // Customer Management has two paths with a plan, so no default: absent
    // and null resolve no target profile skills; a pick resolves its own.
    expect(await profileSkills()).toEqual([]);
    expect(await profileSkills(null)).toEqual([]);
    const quarkus = await profileSkills({ id: 11 });
    expect(quarkus.length).toBeGreaterThan(0);
    expect(await profileSkills({ id: 12 })).toEqual(["7"]);
    expect(quarkus).not.toContain("7");
    // With only Quarkus 3.x on a plan, absent is its profile (the default
    // path).
    delete db.targetProfilePlans[12];
    expect(await profileSkills()).toEqual(quarkus);
    // Spring Boot Application's profile is not one of Customer Management's.
    expect(
      await statusOf(
        resolvePlanSkills({
          stages: [],
          applications: [{ id: 1, targetProfile: { id: 21 } }],
        })
      )
    ).toBe(400);
  });

  it("flags excluded skills and ignores ids that reference nothing", async () => {
    const draft = previewFor(await getMigrationPlanById("5"));
    const excludedDraft = await resolvePlanSkills({
      ...draft,
      excludedSkills: [{ id: "9" }, { id: "9" }, { id: "9999" }],
    });
    const entries = [
      ...excludedDraft.stages.flatMap((group) => group.skills),
      ...excludedDraft.everyStage.flatMap((group) => group.skills),
    ];
    expect([
      ...new Set(
        entries.filter(({ excluded }) => excluded).map(({ skill }) => skill.id)
      ),
    ]).toEqual(["9"]);

    const plain = await resolvePlanSkills(draft);
    const withUnknown = await resolvePlanSkills({
      ...draft,
      stages: [...draft.stages, { agent: { id: "9999" }, name: "Unknown" }],
    });
    // The unknown agent's stage is listed, with nothing in it.
    expect(withUnknown).toEqual({
      ...plain,
      stages: [
        ...plain.stages,
        {
          order: plain.stages.length + 1,
          name: "Unknown",
          agent: { id: "9999", name: "9999" },
          skills: [],
        },
      ],
    });
    expect(
      await resolvePlanSkills({
        stages: [],
        targetProfiles: [],
        applications: undefined,
      })
    ).toEqual({ stages: [], everyStage: [{ skills: [] }] });
    // A target profile deleted meanwhile adds nothing; a malformed id is a
    // 400.
    expect(
      await resolvePlanSkills({ stages: [], targetProfiles: [{ id: 9999 }] })
    ).toEqual({ stages: [], everyStage: [{ skills: [] }] });
    expect(
      await statusOf(
        resolvePlanSkills({
          stages: [],
          // Malformed on purpose: the body is not type checked on the wire.
          targetProfiles: [{ id: "x" } as unknown as { id: number }],
        })
      )
    ).toBe(400);
    expect(
      await resolvePlanSkills({ stages: [], applications: [{ id: 9999 }] })
    ).toEqual({ stages: [], everyStage: [] });
    // No applications is the plan preview; a stage without a name answers
    // an empty one, which the UI words by the stage's order.
    const unnamed = await resolvePlanSkills({
      stages: [{ agent: { id: "2" } }],
      applications: [],
    });
    expect(unnamed.stages.map(({ name }) => name)).toEqual([""]);
    expect(unnamed.everyStage).toEqual([{ skills: [] }]);
  });

  it("rejects a malformed body with 400", async () => {
    const post = (body: unknown) =>
      statusOf(axios.post(P.workflowSkillsResolve, body));
    expect(await post({})).toBe(400);
    expect(await post({ stages: [{ agent: "2" }] })).toBe(400);
    expect(await post({ stages: [], targetProfiles: [{ id: "31" }] })).toBe(
      400
    );
    expect(await post({ stages: [], targetProfiles: {} })).toBe(400);
    expect(await post({ stages: [], excludedSkills: ["9"] })).toBe(400);
    expect(await post({ stages: [], applications: [{ id: "1" }] })).toBe(400);
    expect(await post({ stages: [], applications: {} })).toBe(400);
  });

  it("follows the apiError scenario like every read", async () => {
    setMockWorld({ apiError: true });
    expect(await statusOf(resolvePlanSkills({ stages: [] }))).toBe(503);
  });

  it("lists the plans that resolve a skill, with the resolution's placements", async () => {
    // Skill 3 reaches plan 5 only through an agent's skill collection.
    const draft = requestFor(await getMigrationPlanById("5"));
    await updateMigrationPlan({
      ...draft,
      id: "5",
      excludedSkills: [{ id: "3" }],
    });

    const { plans } = await getSkillPlans("3");
    const names = plans.map(({ plan }) => plan.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    const plan5 = plans.find(({ plan }) => plan.id === "5");
    const preview = await resolvePlanSkills({
      ...previewFor(await getMigrationPlanById("5")),
      excludedSkills: [{ id: "3" }],
    });
    expect(plan5).toEqual({
      plan: { id: "5", name: draft.name },
      placements: preview.stages
        .filter((group) => group.skills.some(({ skill }) => skill.id === "3"))
        .map((group) => {
          const entry = group.skills.find(({ skill }) => skill.id === "3")!;
          return {
            stage: { order: group.order, name: group.name },
            from: entry.from,
            excluded: entry.excluded,
          };
        }),
    });
    expect(plan5?.placements.length).toBeGreaterThan(0);
    expect(
      plan5?.placements.every(
        ({ stage, excluded }) => stage != null && excluded
      )
    ).toBe(true);
    expect(
      plan5?.placements.every(({ from }) =>
        from.every((origin) => origin.kind === "collection")
      )
    ).toBe(true);

    // Every plan, the same as resolving it.
    for (const plan of db.plans) {
      const { stages, everyStage } = await resolvePlanSkills({
        ...previewFor(await getMigrationPlanById(plan.id)),
        excludedSkills: plan.excludedSkills?.map(({ id }) => ({ id })),
      });
      // The plan preview has one every-stage group.
      const contextEntry = everyStage[0]?.skills.find(
        ({ skill }) => skill.id === "3"
      );
      const placements = [
        ...stages.flatMap((group) =>
          group.skills
            .filter(({ skill }) => skill.id === "3")
            .map(({ from, excluded }) => ({
              stage: { order: group.order, name: group.name },
              from,
              excluded,
            }))
        ),
        ...(contextEntry
          ? [{ from: contextEntry.from, excluded: contextEntry.excluded }]
          : []),
      ];
      expect(plans.find((candidate) => candidate.plan.id === plan.id)).toEqual(
        placements.length > 0
          ? { plan: { id: plan.id, name: plan.name }, placements }
          : undefined
      );
    }
  });

  it("answers 404 for an unknown skill's plans and follows the scenarios", async () => {
    expect(await statusOf(getSkillPlans("9999"))).toBe(404);
    setMockWorld({ apiError: true });
    expect(await statusOf(getSkillPlans("3"))).toBe(503);
    // `initial` hides the fixtures: a seeded skill is not found.
    setScenario("initial");
    expect(await statusOf(getSkillPlans("3"))).toBe(404);
  });

  it("stores excludedSkills on create and update, ignores ids that are not skills, and omits them when there are none", async () => {
    const seeded = await getMigrationPlanById("5");
    expect(seeded).not.toHaveProperty("excludedSkills");

    const created = await createMigrationPlan({
      ...requestFor(seeded),
      name: "Plan with an exclusion",
      excludedSkills: [{ id: "9" }, { id: "9" }, { id: "9999" }, { id: "3" }],
    });
    const excluded = [
      { id: "9", name: "Java runtime modernization" },
      { id: "3", name: expect.any(String) },
    ];
    // The create answers with the workflow alone; a read joins the names.
    expect(created.excludedSkills?.map(({ id }) => id)).toEqual(["9", "3"]);
    expect((await getMigrationPlanById(created.id)).excludedSkills).toEqual(
      excluded
    );

    // A malformed value is a 400 and keeps what was stored.
    const request = requestFor(created);
    expect(
      await statusOf(
        updateMigrationPlan({
          ...request,
          id: created.id,
          excludedSkills: ["9"] as unknown as { id: string }[],
        })
      )
    ).toBe(400);
    expect((await getMigrationPlanById(created.id)).excludedSkills).toEqual(
      excluded
    );

    // An id that is not a skill is ignored, as the resolver ignores it.
    await updateMigrationPlan({
      ...request,
      id: created.id,
      excludedSkills: [{ id: "9999" }, { id: "13" }],
    });
    expect((await getMigrationPlanById(created.id)).excludedSkills).toEqual([
      { id: "13", name: "API compatibility checklist" },
    ]);

    await updateMigrationPlan({
      ...request,
      id: created.id,
      excludedSkills: [{ id: "9999" }],
    });
    expect(await getMigrationPlanById(created.id)).not.toHaveProperty(
      "excludedSkills"
    );

    await updateMigrationPlan({
      ...request,
      id: created.id,
      excludedSkills: [{ id: "13" }],
    });
    await updateMigrationPlan({ ...request, id: created.id });
    expect(await getMigrationPlanById(created.id)).not.toHaveProperty(
      "excludedSkills"
    );
  });
});

describe("execution: one source of truth", () => {
  it("shows the same run status in the list, the detail and the inventory", async () => {
    for (const scenario of [
      "running",
      "failed",
      "completed",
      "actionRequired",
    ] as const) {
      setScenario(scenario);
      const list = await getPlanRuns();
      const detail = await getPlanRunById("2");
      expect(list.find((r) => r.id === "2")?.status).toBe(detail.status);
      const migrations = await getApplicationMigrations(
        detail.applications.map((a) => a.id),
        t
      );
      detail.applications.forEach((application, index) => {
        const view = migrations[application.id];
        expect(view.planRun?.id).toBe("2");
        expect(view.planRunPlan?.name).toBe(detail.planName);
        if (detail.status === "AwaitingApproval") {
          // The decision is the first application's: the others passed
          // the stage, and their own runs go on.
          expect(view.intervention).toBe(
            index === 0 ? "actionRequired" : "none"
          );
          expect(view.runPhase).toBe("Running");
        } else {
          expect(view.runPhase).toBe(detail.status);
        }
      });
    }
  });

  it("serves the application view route as the client's composition of the Hub's runs", async () => {
    // The mock composes this route with the client's own adapter, so this
    // guards the route's wiring, not the composition: the next test checks
    // each application's view against fixed expectations.
    const runFields = (view: ApplicationMigrationView) => ({
      // The aggregate reads a run that waits for a decision as Running.
      runPhase:
        view.runPhase === "AwaitingApproval" ? "Running" : view.runPhase,
      currentStage: view.currentStage,
      intervention: view.intervention,
      stages: view.stages.map(({ stageName, phase, completedAt }) => ({
        stageName,
        phase,
        completedAt,
      })),
    });
    for (const scenario of [
      "running",
      "failed",
      "completed",
      "actionRequired",
    ] as const) {
      setScenario(scenario);
      const runs = await getPlanRuns();
      const ids = [
        ...new Set(runs.flatMap((r) => r.applications.map((a) => a.id))),
      ];
      const served = await getApplicationMigrations(ids, t);
      withCapabilities({ applicationMigrations: false });
      const composed = await getApplicationMigrations(ids, t);
      withCapabilities({ applicationMigrations: true });
      for (const id of ids) {
        expect({ id, ...runFields(served[id]) }).toEqual({
          id,
          ...runFields(composed[id]),
        });
      }
    }
  });

  it("gives a run's decision and a stage's failure only to the application whose own run has them", async () => {
    // Run 1 is on Customer Management (1), then Claims Processing (3).
    setScenario("actionRequired");
    let views = await getApplicationMigrations([1, 3], t);
    expect(views[1].intervention).toBe("actionRequired");
    expect(views[1].action).toBeDefined();
    expect(views[1].currentStage).toBe(
      views[1].stages.find((stage) => stage.phase === "AwaitingApproval")
        ?.stageName
    );
    // Claims Processing passed that stage: its own run goes on.
    expect(views[3].intervention).toBe("none");
    expect(views[3].action).toBeUndefined();
    expect(views[3].runPhase).toBe("Running");
    expect(
      views[3].stages.some((stage) => stage.phase === "AwaitingApproval")
    ).toBe(false);

    setScenario("failed");
    views = await getApplicationMigrations([1, 3], t);
    const failed = views[1].stages.find((stage) => stage.phase === "Failed");
    expect(failed?.summary).toBeTruthy();
    const passed = views[3].stages.find(
      (stage) => stage.stageName === failed?.stageName
    );
    expect(passed?.phase).toBe("Succeeded");
    expect(passed?.summary).toBeUndefined();
    expect(passed?.evidence).toBeUndefined();
  });

  it("puts every application of every run in the portfolio", async () => {
    for (const scenario of ["configured", "running"] as const) {
      setScenario(scenario);
      const runs = await getPlanRuns();
      const ids = [
        ...new Set(runs.flatMap((r) => r.applications.map((a) => a.id))),
      ];
      const migrations = await getApplicationMigrations(ids, t);
      const byNumber = (a: number, b: number) => a - b;
      expect(Object.keys(migrations).map(Number).sort(byNumber)).toEqual(
        ids.sort(byNumber)
      );
    }
  });

  it("approving the awaiting stage advances, and the last approval completes the run", async () => {
    setScenario("actionRequired", 1);
    await approveStageRun({ runId: "2", stageId: "4" }, t);
    const advanced = await getPlanRunById("2");
    expect(advanced.stageRuns[0].status).toBe("Succeeded");
    expect(advanced.stageRuns[1].status).toBe("Running");
    // The decision again is accepted and changes nothing; the other one is
    // a conflict, and so is a decision on a stage that never waited.
    const decide = (stage: string, decision: "approve" | "reject") =>
      statusOf(
        axios.post(pathOf(P.stageDecision, { name: "run-2", stage }), {
          decision,
        })
      );
    expect(await decide("4", "approve")).toBe(200);
    expect(await decide("4", "reject")).toBe(409);
    expect(await decide("5", "approve")).toBe(409);
    expect((await getPlanRunById("2")).stageRuns[1].status).toBe("Running");

    setScenario("actionRequired", 3);
    await approveStageRun({ runId: "2", stageId: "6" }, t);
    expect((await getPlanRunById("2")).status).toBe("Succeeded");
  });

  it("starts one run per resolved Plan and returns the created runs", async () => {
    const { planRuns } = await startApplicationMigrations(
      {
        applicationIds: [4, 15],
        planSelection: "recommended",
        targetBranch: "feature/x",
      },
      t
    );
    expect(planRuns).toHaveLength(2);
    // Named as the Hub names them, numbered after the seeded runs.
    expect(planRuns.map(({ name }) => name)).toEqual([
      expect.stringMatching(/^Run #8: /),
      expect.stringMatching(/^Run #9: /),
    ]);
    const migrations = await getApplicationMigrations([4, 15], t);
    for (const ref of planRuns) {
      const run = await getPlanRunById(ref.id);
      expect(run.targetBranch).toBe("feature/x");
      run.applications.forEach((application) => {
        expect(migrations[application.id].planRun?.id).toBe(run.id);
        expect(migrations[application.id].plan?.id).toBe(run.planId);
      });
    }
    // A started application is not startable. The view says so
    // and the UI holds the start: the Hub runs no preflight, so a start
    // that is sent anyway is a run of its own.
    expect(migrations[4].preflight).toBe("blocked");
    const again = await startApplicationMigrations(
      {
        applicationIds: [4],
        planSelection: "recommended",
        targetBranch: "main",
      },
      t
    );
    expect(again.planRuns).toHaveLength(1);
    expect(again.planRuns[0].id).not.toBe(planRuns[0].id);
  });

  it("marks applications with an active or succeeded run as not startable", async () => {
    setScenario("running");
    const running = await getApplicationMigrations([1], t);
    expect(running[1].preflight).toBe("blocked");
    setScenario("completed");
    const completed = await getApplicationMigrations([1], t);
    expect(completed[1].preflight).toBe("blocked");
    setScenario("failed");
    const failed = await getApplicationMigrations([1], t);
    expect(failed[1].preflight).toBe("ready");
  });

  it("surfaces action required in the inventory for the actionRequired scenario", async () => {
    setScenario("actionRequired");
    const migrations = await getApplicationMigrations([1, 2, 3, 4, 5], t);
    expect(
      Object.values(migrations).some((m) => m.intervention === "actionRequired")
    ).toBe(true);
  });
});

describe("mock scenarios", () => {
  it("answers every read with 503 under apiError", async () => {
    setMockWorld({ apiError: true });
    expect(await statusOf(getSkills())).toBe(503);
    expect(await statusOf(getSkillCollectionById("1"))).toBe(503);
    expect(await statusOf(getPlanRunById("1"))).toBe(503);
  });

  it("hides fixture entities in the initial scenario (lists and details agree)", async () => {
    setScenario("initial");
    expect(await getAgents()).toEqual([]);
    expect(await statusOf(getAgentById("1"))).toBe(404);
    expect(await getPlanRuns()).toEqual([]);
  });
});
