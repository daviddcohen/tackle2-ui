import {
  AgentUse,
  EntityId,
  EntityRef,
  MigrationPlan,
  ResolvePlanSkillsRequest,
  Skill,
  SkillCollection,
  SkillOrigin,
  SkillPlansResponse,
  SkillsByStage,
  StageSkill,
  StageSkillsGroup,
} from "./types";

/**
 * The agents include unlisted ones, because a stage may name an Agent applied
 * with kubectl.
 */
export interface PlanSkillSources {
  agents: readonly Pick<
    AgentUse,
    "id" | "name" | "skillIds" | "collectionIds"
  >[];
  collections: readonly Pick<SkillCollection, "id" | "name" | "skills">[];
  skills: readonly Pick<Skill, "id" | "name" | "loadPolicy">[];
}

/** One way a skill reaches a stage. */
interface Reach {
  skill: Pick<Skill, "id" | "name" | "loadPolicy">;
  origin: SkillOrigin;
}

const originKey = (origin: SkillOrigin) =>
  origin.kind === "collection"
    ? `collection:${origin.collection.id}`
    : `${origin.kind}`;

/**
 * The skills of one stage's agent in the controller's order: its own first,
 * then those of each collection.
 */
const agentReaches = (
  agent: PlanSkillSources["agents"][number],
  sources: PlanSkillSources
): Reach[] => {
  const skillOf = (id: EntityId) =>
    sources.skills.find((candidate) => candidate.id === id);
  const agentRef: EntityRef = { id: agent.id, name: agent.name };
  const own = agent.skillIds.flatMap((id): Reach[] => {
    const skill = skillOf(id);
    return skill != null
      ? [{ skill, origin: { kind: "agent", agent: agentRef } }]
      : [];
  });
  const collected = agent.collectionIds.flatMap((collectionId) => {
    const collection = sources.collections.find(
      (candidate) => candidate.id === collectionId
    );
    if (collection == null) return [];
    const origin: SkillOrigin = {
      kind: "collection",
      agent: agentRef,
      collection: { id: collection.id, name: collection.name },
    };
    return collection.skills.flatMap((member): Reach[] => {
      const skill = skillOf(member.id);
      return skill != null ? [{ skill, origin }] : [];
    });
  });
  return [...own, ...collected];
};

/**
 * One entry per skill, which keeps every way that the skill reaches the stage.
 */
const toStageSkills = (reaches: Reach[]): StageSkill[] => {
  const entries: StageSkill[] = [];
  reaches.forEach(({ skill, origin }) => {
    let entry = entries.find((candidate) => candidate.skill.id === skill.id);
    if (entry == null) {
      entry = {
        skill: { id: skill.id, name: skill.name },
        loadPolicy: skill.loadPolicy ?? "skill",
        from: [],
        excluded: false,
      };
      entries.push(entry);
    }
    if (!entry.from.some((other) => originKey(other) === originKey(origin))) {
      entry.from.push(origin);
    }
  });
  return entries;
};

/**
 * The skills that each stage of a plan gets, worked out on the client for a Hub
 * without the resolve route (`planSkillResolve`). Only the skills of the agents
 * and their collections are known here, so `everyStage` is empty and nothing is
 * excluded.
 */
export const composePlanSkills = (
  request: ResolvePlanSkillsRequest,
  sources: PlanSkillSources
): SkillsByStage => ({
  stages: request.stages.map((stage, index): StageSkillsGroup => {
    const agent = sources.agents.find(
      (candidate) => candidate.id === stage.agent.id
    );
    return {
      order: index + 1,
      name: stage.name ?? "",
      agent: { id: stage.agent.id, name: agent?.name ?? stage.agent.id },
      skills: agent != null ? toStageSkills(agentReaches(agent, sources)) : [],
    };
  }),
  everyStage: [],
});

/**
 * The plans whose stages get one skill, within the limits of
 * `composePlanSkills`.
 */
export const composeSkillPlans = (
  skillId: EntityId,
  plans: readonly Pick<MigrationPlan, "id" | "name" | "stages">[],
  sources: PlanSkillSources
): SkillPlansResponse => ({
  plans: plans
    .flatMap((plan) => {
      const stages = [...plan.stages].sort((a, b) => a.order - b.order);
      const resolution = composePlanSkills(
        {
          stages: stages.map((stage) => ({
            agent: { id: stage.agent.id },
            name: stage.name,
          })),
        },
        sources
      );
      const placements = resolution.stages.flatMap((group) =>
        group.skills
          .filter(({ skill }) => skill.id === skillId)
          .map(({ from, excluded }) => ({
            stage: { order: group.order, name: group.name },
            from,
            excluded,
          }))
      );
      return placements.length > 0
        ? [{ plan: { id: plan.id, name: plan.name }, placements }]
        : [];
    })
    .sort((a, b) => a.plan.name.localeCompare(b.plan.name)),
});
