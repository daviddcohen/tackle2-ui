/**
 * Read leniently: Go writes an empty list as null, and a newer Hub may name an
 * origin this UI does not know.
 */
import type { SkillWorkflows } from "@app/api/agentic/proposed";

import type { SkillOrigin, SkillsByStage, StageSkill } from "../types";

import { toLoadPolicy } from "./skills";

const ORIGIN_OBJECTS: Record<SkillOrigin["kind"], readonly string[]> = {
  agent: ["agent"],
  collection: ["collection"],
  archetype: ["archetype"],
  targetProfile: ["targetProfile", "archetype"],
  application: ["application"],
};

export const knownOrigins = (
  from: readonly SkillOrigin[] | null | undefined
): SkillOrigin[] =>
  (from ?? []).filter((origin) =>
    ORIGIN_OBJECTS[origin.kind]?.every(
      (key) => (origin as Record<string, unknown>)[key] != null
    )
  );

export const toSkillPlans = (answer: SkillWorkflows): SkillWorkflows =>
  // No list is not an empty one: the page shows it as unavailable.
  answer?.plans == null
    ? answer
    : {
        ...answer,
        plans: answer.plans.map(({ plan, placements }) => ({
          plan: { ...plan, name: plan.name || plan.id },
          placements: (placements ?? []).map((placement) => ({
            ...placement,
            from: knownOrigins(placement.from),
          })),
        })),
      };

const toSkillsGroup = <T extends { skills: StageSkill[] }>(group: T): T => ({
  ...group,
  skills: (group.skills ?? []).map((entry) => ({
    ...entry,
    loadPolicy: toLoadPolicy(entry.loadPolicy),
    from: knownOrigins(entry.from),
  })),
});

export const toResolvedSkills = (answer: SkillsByStage): SkillsByStage =>
  // No group is not an empty one: the page shows it as unavailable.
  answer?.stages == null || answer.everyStage == null
    ? answer
    : {
        ...answer,
        stages: answer.stages.map(toSkillsGroup),
        everyStage: answer.everyStage.map(toSkillsGroup),
      };
