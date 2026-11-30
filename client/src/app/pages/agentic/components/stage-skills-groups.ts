import { TFunction } from "i18next";

import {
  EntityId,
  EveryStageSkillsGroup,
  SkillsByStage,
  StageSkill,
  StageSkillsGroup,
  inStageOrder,
} from "@app/agentic";

/** A plan cannot exclude a skill attached to the application itself. */
export const isAttachedToApplication = ({ from }: StageSkill) =>
  from.some((origin) => origin.kind === "application");

/**
 * Where a skill sits: "every stage" when an Every stage group has it, else
 * "stage 3" or "stages 1 and 3". Undefined when no group has it (an
 * exclusion that no longer resolves).
 */
export const skillStagesText = (
  t: TFunction,
  skills: SkillsByStage,
  skillId: EntityId
): string | undefined => {
  const has = (entries: StageSkill[]) =>
    entries.some(({ skill }) => skill.id === skillId);
  if (skills.everyStage.some((group) => has(group.skills))) {
    return t("agentic.plan.stagesListEvery");
  }
  const numbers = skills.stages
    .filter((group) => has(group.skills))
    .map((group) => group.order)
    .sort((a, b) => a - b)
    .map(String);
  return numbers.length > 0
    ? t("agentic.plan.stagesList", { count: numbers.length, numbers })
    : undefined;
};

/** Which part of the skills a table shows: a key left out does not filter. */
export interface StageSkillsFilter {
  stageId?: EntityId;
  applicationId?: number;
}

/** One `Tbody` of the skills table: a stage, or an Every stage group. */
export type Group =
  | { kind: "stage"; key: string; group: StageSkillsGroup }
  | { kind: "everyStage"; key: string; group: EveryStageSkillsGroup };

/**
 * The table's groups: the stages in order (only `filter.stageId`'s when
 * given), then the Every stage groups (only `filter.applicationId`'s when
 * given). Keys: `stage-{order}`, `every-stage-{applicationId}`, or
 * `every-stage-plan-{index}` for a plan's group, which has no application.
 */
export const toSkillGroups = (
  skills: SkillsByStage,
  filter?: StageSkillsFilter
): Group[] => [
  ...inStageOrder(skills.stages)
    .filter(
      (stage) => filter?.stageId == null || stage.stageId === filter.stageId
    )
    .map(
      (group): Group => ({
        kind: "stage",
        key: `stage-${group.order}`,
        group,
      })
    ),
  ...skills.everyStage
    .filter(
      (group) =>
        filter?.applicationId == null ||
        group.application?.id === filter.applicationId
    )
    .map(
      (group, index): Group => ({
        kind: "everyStage",
        key: `every-stage-${group.application?.id ?? `plan-${index}`}`,
        group,
      })
    ),
];

/**
 * The empty state the loaded table shows instead of its groups, or
 * undefined when it has groups to show. "noStages" ("Add a stage to see
 * what it gets.") for a plan draft without stages, whose resolver still
 * answers its empty Every stage group, so this looks at the stages, not at
 * every group; and for no groups at all without a filter. "noSkills" when
 * the filter matches no group (a stage or application the data does not
 * cover).
 */
export const skillsEmptyState = (
  skills: SkillsByStage,
  groups: Group[],
  filter?: StageSkillsFilter
): "noStages" | "noSkills" | undefined => {
  if (filter?.stageId == null && skills.stages.length === 0) {
    return "noStages";
  }
  if (groups.length === 0) {
    return filter == null ? "noStages" : "noSkills";
  }
  return undefined;
};
