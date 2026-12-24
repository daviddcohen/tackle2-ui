import type {
  AgentRunSkill,
  ProposedWorkflowRun,
} from "@app/api/agentic/proposed";

import { type StageAgentRun, stageAgentRunsOf } from "../observability";
import { type PlanSkillSources, composePlanSkills } from "../plan-skills";
import type {
  EntityId,
  EntityRef,
  PlanRun,
  SkillOrigin,
  SkillsByStage,
  StageSkill,
  StageSkillsGroup,
} from "../types";

import { knownOrigins } from "./skill-origins";
import { toLoadPolicy } from "./skills";

const RUN_ORIGINS: SkillOrigin["kind"][] = [
  "archetype",
  "targetProfile",
  "application",
];

const namedRef = (
  id: EntityId,
  list: readonly EntityRef[] | undefined
): EntityRef => ({ id, name: list?.find((one) => one.id === id)?.name ?? id });

/**
 * The skills of a run, by stage. A stage that started without reporting its
 * skills is unknown, not empty. Undefined when nothing is known of any stage.
 */
export const toRunSkills = (
  run: ProposedWorkflowRun,
  { application, stageRuns }: Pick<PlanRun, "application" | "stageRuns">,
  agentRuns: readonly StageAgentRun[],
  sources?: PlanSkillSources
): SkillsByStage | undefined => {
  const stages = stageRuns.map((stage): StageSkillsGroup => {
    const { agent, name, order, stageId } = stage;
    const toSkill = (skill: AgentRunSkill): StageSkill => ({
      skill: namedRef(skill.name, sources?.skills),
      loadPolicy: toLoadPolicy(skill.type),
      from: (skill.from ?? []).flatMap((origin): SkillOrigin[] => {
        switch (origin.kind) {
          case "agent":
            return [{ kind: "agent", agent }];
          case "collection":
            return origin.name
              ? [
                  {
                    kind: "collection",
                    agent,
                    collection: namedRef(origin.name, sources?.collections),
                  },
                ]
              : [];
          default:
            return [];
        }
      }),
      excluded: skill.excluded ?? false,
    });
    const group = { order, name, agent, stageId };
    const reported = stageAgentRunsOf(agentRuns, stageId)[0]?.skills;
    // Go writes an empty list as null; an absent one was not reported.
    if (reported !== undefined) {
      return {
        ...group,
        skills: (reported ?? []).filter(({ name }) => name).map(toSkill),
      };
    }
    if (
      stage.status !== "Pending" ||
      !sources?.agents.some(({ id }) => id === agent.id)
    ) {
      return { ...group, skills: [], isUnknown: true };
    }
    const excluded = [
      ...(run.spec.skills?.exclude ?? []),
      ...(run.status?.stages?.find((part) => part.name === stageId)?.skills
        ?.exclude ?? []),
    ].map(({ ref }) => ref);
    const [composed] = composePlanSkills(
      { stages: [{ agent, name }] },
      sources
    ).stages;
    return {
      ...group,
      skills: composed.skills.map((entry) => ({
        ...entry,
        excluded: excluded.includes(entry.skill.id),
      })),
    };
  });
  const { skillCards } = run.spec;
  if (
    stages.length === 0 ||
    (skillCards === undefined && stages.every(({ isUnknown }) => isUnknown))
  ) {
    return undefined;
  }
  return {
    stages,
    everyStage:
      skillCards !== undefined
        ? [
            {
              application,
              skills: (skillCards ?? []).map(({ ref, from, excluded }) => ({
                skill: namedRef(ref, sources?.skills),
                loadPolicy:
                  sources?.skills.find(({ id }) => id === ref)?.loadPolicy ??
                  "skill",
                from: knownOrigins(from).filter(({ kind }) =>
                  RUN_ORIGINS.includes(kind)
                ),
                excluded: excluded ?? false,
              })),
            },
          ]
        : [],
  };
};
