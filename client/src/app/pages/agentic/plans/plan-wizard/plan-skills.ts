import { EntityId, EntityRef, SkillsByStage, StageSkill } from "@app/agentic";
import { universalComparator } from "@app/utils/utils";

import { isAttachedToApplication } from "../../components/stage-skills-groups";

/**
 * A stage of the resolve request. Stages without an agent are not in the
 * request, so the numbers can have gaps.
 */
export interface DraftStageTitle {
  order: number;
  name: string;
}

/**
 * The server's groups with the names and the unsaved exclusions of the form. A
 * plan cannot exclude a skill that is attached to the application itself.
 */
export const draftSkillsByStage = (
  skills: SkillsByStage,
  stageTitles: DraftStageTitle[],
  excludedIds: EntityId[]
): SkillsByStage => {
  const mark = (entry: StageSkill): StageSkill => ({
    ...entry,
    excluded:
      excludedIds.includes(entry.skill.id) && !isAttachedToApplication(entry),
  });
  return {
    stages: skills.stages.map((group, index) => ({
      ...group,
      order: stageTitles[index]?.order ?? group.order,
      name: stageTitles[index]?.name ?? group.name,
      skills: group.skills.map(mark),
    })),
    everyStage: skills.everyStage.map((group) => ({
      ...group,
      skills: group.skills.map(mark),
    })),
  };
};

export const draftSkills = (skills: SkillsByStage): EntityRef[] => {
  const byId = new Map<EntityId, EntityRef>();
  for (const group of [...skills.stages, ...skills.everyStage]) {
    for (const { skill } of group.skills) {
      byId.set(skill.id, skill);
    }
  }
  return [...byId.values()].sort((a, b) => universalComparator(a.name, b.name));
};

export const excludedDraftSkills = (
  skills: SkillsByStage,
  excludedIds: EntityId[]
) => draftSkills(skills).filter((skill) => excludedIds.includes(skill.id));
