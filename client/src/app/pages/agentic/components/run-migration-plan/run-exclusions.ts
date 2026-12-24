import { EntityId, EntityRef, SkillsByStage, StageSkill } from "@app/agentic";
import {
  isAttachedToApplication,
  toSkillGroups,
} from "@app/pages/agentic/components/stage-skills-groups";
import { universalComparator } from "@app/utils/utils";

const allEntries = (skills: SkillsByStage): StageSkill[] => [
  ...skills.stages.flatMap((group) => group.skills),
  ...skills.everyStage.flatMap((group) => group.skills),
];

/** The skills the plan excludes: any row the server marked excluded. */
export const planExcludedSkillIds = (skills: SkillsByStage): Set<EntityId> =>
  new Set(
    allEntries(skills)
      .filter(({ excluded }) => excluded)
      .map(({ skill }) => skill.id)
  );

/**
 * Whether the plan excludes a row, whatever the run does. A plan exclusion
 * never reaches a skill attached to the application itself, so that row can
 * still be cleared for the run.
 */
export const isPlanExcludedRow =
  (planExcluded: ReadonlySet<EntityId>) => (entry: StageSkill) =>
    planExcluded.has(entry.skill.id) && !isAttachedToApplication(entry);

/** The skills as the run gets them: a run exclusion marks every row of a skill. */
export const withRunExclusions = (
  skills: SkillsByStage,
  excludedIds: readonly EntityId[]
): SkillsByStage => {
  const excluded = new Set(excludedIds);
  const mark = (entry: StageSkill): StageSkill =>
    excluded.has(entry.skill.id) ? { ...entry, excluded: true } : entry;
  return {
    stages: skills.stages.map((group) => ({
      ...group,
      skills: group.skills.map(mark),
    })),
    everyStage: skills.everyStage.map((group) => ({
      ...group,
      skills: group.skills.map(mark),
    })),
  };
};

/**
 * The run exclusions to send: only those of a skill that the runs would still
 * get. All are sent when the skills could not be read, because it is then not
 * known which still apply.
 */
export const runExclusionsToSend = (
  skills: SkillsByStage | undefined,
  excludedIds: readonly EntityId[]
): EntityId[] => {
  if (skills == null) return [...excludedIds];
  const isPlanExcluded = isPlanExcludedRow(planExcludedSkillIds(skills));
  const changeable = new Set(
    allEntries(skills)
      .filter((entry) => !isPlanExcluded(entry))
      .map(({ skill }) => skill.id)
  );
  return excludedIds.filter((skillId) => changeable.has(skillId));
};

/**
 * The skills the runs of a plan on `applicationCount` applications get, by
 * name, each with how many of them get it.
 */
export const includedSkills = (
  skills: SkillsByStage,
  applicationCount: number
) => {
  const included = new Map<
    EntityId,
    EntityRef & { applicationCount: number }
  >();
  toSkillGroups(skills, undefined, applicationCount).forEach((group) => {
    const entries =
      group.kind === "everyApplication"
        ? group.skills
        : group.group.skills.map((entry) => ({ ...entry, applicationCount }));
    entries.forEach(({ skill: { id, name }, excluded, applicationCount }) => {
      if (excluded) return;
      included.set(id, {
        id,
        name,
        applicationCount: Math.max(
          applicationCount,
          included.get(id)?.applicationCount ?? 0
        ),
      });
    });
  });
  return [...included.values()].sort((a, b) =>
    universalComparator(a.name, b.name)
  );
};
