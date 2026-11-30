import { EntityId, EntityRef, SkillsByStage, StageSkill } from "@app/agentic";
import { universalComparator } from "@app/utils/utils";

import { isAttachedToApplication } from "../../components/stage-skills-groups";

/** A draft stage the resolve request holds, by position: its number and name. */
export interface DraftStageTitle {
  order: number;
  name: string;
}

/**
 * The draft as the Skills step shows it: the server's groups, named
 * and numbered after the wizard's stages (the request leaves out stages
 * without an agent, and holds no names, so typing one refetches nothing),
 * and marked excluded by the wizard's unsaved exclusions instead of the
 * server's flag. An exclusion is per plan: it marks every row of the skill,
 * except a skill attached to the application itself (never excludable).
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

/** Every skill of the draft once, in name order. */
export const draftSkills = (skills: SkillsByStage): EntityRef[] => {
  const byId = new Map<EntityId, EntityRef>();
  for (const group of [...skills.stages, ...skills.everyStage]) {
    for (const { skill } of group.skills) {
      byId.set(skill.id, skill);
    }
  }
  return [...byId.values()].sort((a, b) => universalComparator(a.name, b.name));
};

/** The excluded skills of the draft that it still has, in name order. */
export const excludedDraftSkills = (
  skills: SkillsByStage,
  excludedIds: EntityId[]
) => draftSkills(skills).filter((skill) => excludedIds.includes(skill.id));

export type ExcludedSummaryKey =
  | "agentic.plan.skillsNewlyExcluded"
  | "agentic.plan.skillsNoLongerExcluded"
  | "agentic.plan.skillsStillExcluded";

export interface ExcludedSummary {
  /** The groups that have skills, in display order. */
  groups: { key: ExcludedSummaryKey; skills: EntityRef[] }[];
  /** One group whose prefix only repeats the term: show the names alone. */
  isPlain: boolean;
}

/**
 * The Review step's "Excluded skills" groups. A new plan has one group,
 * its exclusions. An edit (`savedExcluded` given) groups each excluded skill
 * once by what the save changes; a saved exclusion that no longer resolves
 * is "No longer excluded" (the save drops it). Under "Excluded skills", a
 * lone "Newly excluded:" or "Still excluded:" only repeats the term, so the
 * names alone say enough; "No longer excluded" always needs its prefix.
 */
export const excludedSummaryGroups = (
  draft: SkillsByStage,
  excludedIds: EntityId[],
  savedExcluded: EntityRef[] | undefined
): ExcludedSummary => {
  const excluded = excludedDraftSkills(draft, excludedIds);
  if (savedExcluded == null) {
    return {
      groups:
        excluded.length > 0
          ? [{ key: "agentic.plan.skillsNewlyExcluded", skills: excluded }]
          : [],
      isPlain: true,
    };
  }
  const savedIds = new Set(savedExcluded.map((skill) => skill.id));
  const excludedIdSet = new Set(excluded.map((skill) => skill.id));
  const groups: ExcludedSummary["groups"] = [
    {
      key: "agentic.plan.skillsNewlyExcluded" as const,
      skills: excluded.filter((skill) => !savedIds.has(skill.id)),
    },
    {
      key: "agentic.plan.skillsNoLongerExcluded" as const,
      skills: savedExcluded
        .filter((skill) => !excludedIdSet.has(skill.id))
        .sort((a, b) => universalComparator(a.name, b.name)),
    },
    {
      key: "agentic.plan.skillsStillExcluded" as const,
      skills: excluded.filter((skill) => savedIds.has(skill.id)),
    },
  ].filter(({ skills }) => skills.length > 0);
  return {
    groups,
    isPlain:
      groups.length === 1 &&
      groups[0].key !== "agentic.plan.skillsNoLongerExcluded",
  };
};
