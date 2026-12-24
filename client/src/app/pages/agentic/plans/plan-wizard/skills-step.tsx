import * as React from "react";
import { useTranslation } from "react-i18next";
import { Content } from "@patternfly/react-core";
import accessibility from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";

import { EntityRef } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";

import { expandRowRanges } from "../../components/expand-row-ranges";
import { PlanSkillsSection } from "../../components/plan-skills-section";
import { skillStagesText } from "../../components/stage-skills-groups";
import { StageSkillsTable } from "../../components/stage-skills-table";

import { draftSkillsByStage, excludedDraftSkills } from "./plan-skills";
import type { PlanWizardForm } from "./use-plan-wizard-form";

/** A failed read of the skills never blocks Next or Save. */
export const SkillsStep: React.FC<{ form: PlanWizardForm }> = ({ form }) => {
  const { t } = useTranslation();
  const { skillsQuery } = form;
  const excludedIds = form.values.excludedSkillIds;
  const canExclude = capabilities.skillExclusions;
  // The live region announces the last change, until the draft resolves anew.
  const [lastChange, setLastChange] = React.useState<{
    skill: EntityRef;
    included: boolean;
  }>();
  const resolved = skillsQuery.skillsByStage;
  React.useEffect(() => setLastChange(undefined), [resolved]);

  const include = canExclude
    ? {
        onChange: (skill: EntityRef, included: boolean) => {
          setLastChange({ skill, included });
          form.setSkillIncluded(skill, included);
        },
      }
    : undefined;
  const tableProps = {
    context: "plan" as const,
    include,
    rowIndexOffset: expandRowRanges.wizardSkills,
    "aria-label": t("agentic.stageSkills.title"),
  };
  return (
    <PlanSkillsSection
      query={skillsQuery}
      loading={
        <StageSkillsTable {...tableProps} skills={undefined} isLoading />
      }
      // Reading an answer without the skills by stage again cannot help, so the
      // table says "Unavailable" and offers no retry.
      unavailable={<StageSkillsTable {...tableProps} skills={undefined} />}
    >
      {(skills, resultRef) => {
        const draft = draftSkillsByStage(skills, form.stageTitles, excludedIds);
        const hasLiveLine = canExclude && draft.stages.length > 0;
        const excludedCount = excludedDraftSkills(draft, excludedIds).length;
        // The region is always rendered, so that a screen reader announces the
        // change.
        const liveText =
          lastChange != null
            ? [
                t(
                  lastChange.included
                    ? "agentic.plan.skillChangeIncluded"
                    : "agentic.plan.skillChangeExcluded",
                  {
                    skill: lastChange.skill.name,
                    stages:
                      skillStagesText(t, draft, lastChange.skill.id) ??
                      t("agentic.plan.stagesListEvery"),
                  }
                ),
                t("agentic.plan.skillsExcludedTotal", { count: excludedCount }),
              ].join(" ")
            : "";
        return (
          <>
            {hasLiveLine && (
              <Content
                component="p"
                aria-live="polite"
                className={accessibility.screenReader}
              >
                {liveText}
              </Content>
            )}
            <div ref={resultRef} tabIndex={-1}>
              <StageSkillsTable {...tableProps} skills={draft} />
            </div>
          </>
        );
      }}
    </PlanSkillsSection>
  );
};
