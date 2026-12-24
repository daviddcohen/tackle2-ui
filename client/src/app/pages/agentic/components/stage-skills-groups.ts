import { TFunction } from "i18next";

import {
  EntityId,
  EveryStageSkillsGroup,
  SkillOrigin,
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

/**
 * One row of the merged Every stage group, when a plan starts on several
 * applications.
 */
export interface MergedStageSkill extends StageSkill {
  /** How many of the applications get it. */
  applicationCount: number;
}

/** One `Tbody` of the skills table: a stage, or an Every stage group. */
export type Group =
  | { kind: "stage"; key: string; group: StageSkillsGroup }
  | { kind: "everyStage"; key: string; group: EveryStageSkillsGroup }
  | {
      kind: "everyApplication";
      key: string;
      /** How many applications the plan starts on. */
      applicationCount: number;
      skills: MergedStageSkill[];
    };

const ORIGIN_ORDER: SkillOrigin["kind"][] = [
  "agent",
  "collection",
  "archetype",
  "targetProfile",
  "application",
];

const originKey = (origin: SkillOrigin): string => {
  switch (origin.kind) {
    case "agent":
      return `agent:${origin.agent.id}`;
    case "collection":
      return `collection:${origin.agent.id}:${origin.collection.id}`;
    case "archetype":
      return `archetype:${origin.archetype.id}`;
    case "targetProfile":
      return `targetProfile:${origin.targetProfile.id}`;
    case "application":
      return `application:${origin.application.id}`;
  }
};

/**
 * Merges the Every stage groups of several applications into one: a row per
 * skill, with all its origins and the number of applications that get it. A
 * skill excluded for only some of them has two rows.
 */
export const mergeEveryStage = (
  groups: EveryStageSkillsGroup[]
): MergedStageSkill[] => {
  const rows = new Map<
    string,
    {
      entry: StageSkill;
      origins: Map<string, SkillOrigin>;
      applications: Set<number>;
    }
  >();
  groups.forEach((group, index) => {
    group.skills.forEach((entry) => {
      const key = `${entry.skill.id}|${entry.excluded}`;
      const row = rows.get(key) ?? {
        entry,
        origins: new Map(),
        applications: new Set(),
      };
      entry.from.forEach((origin) =>
        row.origins.set(originKey(origin), origin)
      );
      row.applications.add(group.application?.id ?? -1 - index);
      rows.set(key, row);
    });
  });
  return [...rows.values()].map(({ entry, origins, applications }) => {
    const from = [...origins.values()].sort(
      (a, b) => ORIGIN_ORDER.indexOf(a.kind) - ORIGIN_ORDER.indexOf(b.kind)
    );
    return { ...entry, from, applicationCount: applications.size };
  });
};

/**
 * The stages in order, then the Every stage groups. With several applications,
 * their groups become one, unless `filter` names an application.
 */
export const toSkillGroups = (
  skills: SkillsByStage,
  filter?: StageSkillsFilter,
  applicationCount?: number
): Group[] => {
  const everyStage = skills.everyStage.filter(
    (group) =>
      filter?.applicationId == null ||
      group.application?.id === filter.applicationId
  );
  const applicationGroups = everyStage.filter(
    (group) => group.application != null
  ).length;
  // Never fewer than the groups say, whatever the caller counted.
  const total = Math.max(applicationCount ?? 0, applicationGroups);
  const isMerged =
    filter?.applicationId == null && applicationGroups > 0 && total > 1;
  return [
    ...inStageOrder(skills.stages)
      .filter(
        (stage) => filter?.stageId == null || stage.stageId === filter.stageId
      )
      .map((group): Group => ({
        kind: "stage",
        key: `stage-${group.order}`,
        group,
      })),
    ...(isMerged
      ? [
          {
            kind: "everyApplication" as const,
            key: "every-stage-applications",
            applicationCount: total,
            skills: mergeEveryStage(everyStage),
          },
        ]
      : everyStage.map((group, index): Group => ({
          kind: "everyStage",
          key: `every-stage-${group.application?.id ?? `plan-${index}`}`,
          group,
        }))),
  ];
};

/**
 * Which empty state the table shows, or undefined when it has groups. A plan
 * draft without stages still has an empty Every stage group, so this checks
 * the stages too.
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
