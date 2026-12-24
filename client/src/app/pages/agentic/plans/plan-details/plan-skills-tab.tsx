import * as React from "react";
import { useTranslation } from "react-i18next";
import { PageSection } from "@patternfly/react-core";

import { PlanSkillsQuery } from "@app/queries/agentic";

import { expandRowRanges } from "../../components/expand-row-ranges";
import { PlanSkillsSection } from "../../components/plan-skills-section";
import { StageSkillsTable } from "../../components/stage-skills-table";

export interface PlanSkillsTabProps {
  skillsQuery: PlanSkillsQuery;
}

export const PlanSkillsTab: React.FC<PlanSkillsTabProps> = ({
  skillsQuery,
}) => {
  const { t } = useTranslation();
  const tableProps = {
    context: "plan" as const,
    rowIndexOffset: expandRowRanges.planSkills,
    "aria-label": t("agentic.stageSkills.title"),
  };

  return (
    <PageSection hasBodyWrapper={false}>
      <PlanSkillsSection
        query={skillsQuery}
        errorTitleHeadingLevel="h2"
        // The skeleton rows have the same wrapper as the result, so that the
        // table does not move when the skills arrive.
        loading={
          <div tabIndex={-1}>
            <StageSkillsTable {...tableProps} skills={undefined} isLoading />
          </div>
        }
        unavailable={<StageSkillsTable {...tableProps} skills={undefined} />}
      >
        {(skills, resultRef) => (
          <div ref={resultRef} tabIndex={-1}>
            <StageSkillsTable {...tableProps} skills={skills} hasLinks />
          </div>
        )}
      </PlanSkillsSection>
    </PageSection>
  );
};
