import * as React from "react";
import { useTranslation } from "react-i18next";

import { PlanRun } from "@app/agentic";

import { expandRowRanges } from "../../components/expand-row-ranges";
import { StageSkillsTable } from "../../components/stage-skills-table";

export interface RunSkillsTableProps {
  planRun: PlanRun;
  /** A stage page: only this stage's group and the run's Every stage group. */
  stageId?: string;
  isLoading: boolean;
}

/**
 * Skills that are not known read "Unavailable", never "No skills". An excluded
 * row says whether the start or the plan left the skill out.
 */
export const RunSkillsTable: React.FC<RunSkillsTableProps> = ({
  planRun,
  stageId,
  isLoading,
}) => {
  const { t } = useTranslation();
  const runExcluded = new Set(
    (planRun.excludedSkills ?? []).map(({ id }) => id)
  );
  const { skills } = planRun;
  const isKnown =
    stageId == null ||
    (skills != null && skills.everyStage.length > 0) ||
    skills?.stages.find((group) => group.stageId === stageId)?.isUnknown !==
      true;
  return (
    <StageSkillsTable
      skills={isKnown ? skills : undefined}
      isLoading={isLoading}
      context="run"
      filter={
        stageId != null
          ? { stageId, applicationId: planRun.application?.id }
          : undefined
      }
      hasLinks
      excludedLabel={({ skill }) => ({
        text: runExcluded.has(skill.id)
          ? t("agentic.runSkills.excludedForRun")
          : t("agentic.runSkills.excludedByPlan"),
      })}
      rowIndexOffset={
        stageId != null
          ? expandRowRanges.stageRunSkills
          : expandRowRanges.planRunSkills
      }
      aria-label={t("agentic.stageSkills.title")}
    />
  );
};
