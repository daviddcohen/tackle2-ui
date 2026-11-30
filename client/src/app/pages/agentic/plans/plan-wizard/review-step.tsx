import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertActionLink,
  Content,
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  Skeleton,
  Stack,
  StackItem,
  useWizardContext,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { Agent, EntityId, EntityRef, ModelProjection } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { PlanSkillsQuery, planSkillsState } from "@app/queries/agentic";

import { DetailSection, DetailSections } from "../../components/detail-section";
import { expandRowRanges } from "../../components/expand-row-ranges";
import { skillStagesText } from "../../components/stage-skills-groups";
import { StagesTable, StagesTableRow } from "../components/stages-table";

import {
  DraftStageTitle,
  draftSkillsByStage,
  excludedSummaryGroups,
} from "./plan-skills";
import { EditableStepId } from "./use-plan-wizard-form";

/**
 * Shown on the Review step when submitting found invalid fields: names the
 * step that holds them and moves there.
 */
const InvalidStepAlert: React.FC<{
  stepId: EditableStepId;
  stepName: string;
}> = ({ stepId, stepName }) => {
  const { t } = useTranslation();
  const { goToStepById } = useWizardContext();
  return (
    <Alert
      isInline
      variant="danger"
      component="h3"
      title={t("agentic.plan.validation.invalidStep", { step: stepName })}
      actionLinks={
        <AlertActionLink onClick={() => goToStepById(stepId)}>
          {t("agentic.plan.validation.goToStep", { step: stepName })}
        </AlertActionLink>
      }
    />
  );
};

export interface PlanSkillsSummaryProps {
  query: PlanSkillsQuery;
  stageTitles: DraftStageTitle[];
  excludedIds: EntityId[];
  /** The saved plan's exclusions, in edit mode: the lines name the changes. */
  savedExcluded?: EntityRef[];
}

/**
 * The "Excluded skills" fact on the Review step: "None", or one
 * line per excluded skill with its stages ("Quarkus best practices (every
 * stage)"); no count of skills. In edit mode the lines are grouped by what
 * the save changes (`excludedSummaryGroups`).
 */
const PlanSkillsSummary: React.FC<PlanSkillsSummaryProps> = ({
  query,
  stageTitles,
  excludedIds,
  savedExcluded,
}) => {
  const { t } = useTranslation();
  const state = planSkillsState(query);
  if (state === "loading") {
    return (
      <Skeleton
        width="12rem"
        screenreaderText={t("agentic.plan.loadingSkillsShort")}
      />
    );
  }
  if (state === "error" || state === "unavailable") {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }

  const draft = draftSkillsByStage(
    query.skillsByStage ?? { stages: [], everyStage: [] },
    stageTitles,
    excludedIds
  );
  const named = (skill: EntityRef) => {
    const stages = skillStagesText(t, draft, skill.id);
    return stages != null
      ? t("agentic.plan.reviewExcludedSkill", { skill: skill.name, stages })
      : skill.name;
  };
  const { groups, isPlain } = excludedSummaryGroups(
    draft,
    excludedIds,
    savedExcluded
  );
  if (groups.length === 0) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  if (isPlain) {
    return (
      <Stack>
        {groups[0].skills.map((skill) => (
          <StackItem key={skill.id}>{named(skill)}</StackItem>
        ))}
      </Stack>
    );
  }
  return (
    <Stack>
      {groups.map(({ key, skills }) => (
        <StackItem key={key}>
          {t(key, { names: skills.map(named).join(", ") })}
        </StackItem>
      ))}
    </Stack>
  );
};

/** What the Review step shows of the form. */
export interface ReviewValues {
  name: string;
  description: string;
  excludedSkillIds: EntityId[];
}

export interface ReviewStepProps {
  isEdit: boolean;
  values: ReviewValues;
  stageRows: StagesTableRow[];
  /** Undefined while the agents query loads or after it failed. */
  agents: Agent[] | undefined;
  /** Undefined while the models query loads or after it failed. */
  models: ModelProjection[] | undefined;
  isLoadingAgentsOrModels: boolean;
  skillsQuery: PlanSkillsQuery;
  stageTitles: DraftStageTitle[];
  /** The saved plan's exclusions, in edit mode. */
  savedExcluded?: EntityRef[];
  /** The step that blocked the last submit. */
  invalidStepId?: EditableStepId;
  stepNames: Record<EditableStepId, string>;
  /** A step the wizard must go to (a failed create), then `onStepShown`. */
  requestedStepId?: EditableStepId;
  onStepShown: () => void;
}

/**
 * The Review step: the plan's name, description and excluded skills, then
 * its stages. It renders inside the Wizard, so it moves to the step a
 * failed submit asks for.
 */
export const ReviewStep: React.FC<ReviewStepProps> = ({
  isEdit,
  values,
  stageRows,
  agents,
  models,
  isLoadingAgentsOrModels,
  skillsQuery,
  stageTitles,
  savedExcluded,
  invalidStepId,
  stepNames,
  requestedStepId,
  onStepShown,
}) => {
  const { t } = useTranslation();
  const { goToStepById } = useWizardContext();
  React.useEffect(() => {
    if (requestedStepId != null) {
      goToStepById(requestedStepId);
      onStepShown();
    }
  }, [requestedStepId, goToStepById, onStepShown]);

  return (
    <DetailSections>
      {invalidStepId != null && (
        <InvalidStepAlert
          stepId={invalidStepId}
          stepName={stepNames[invalidStepId]}
        />
      )}
      <Content component="p" className={textStyles.textColorSubtle}>
        {isEdit ? t("agentic.plan.reviewEdit") : t("agentic.plan.reviewCreate")}
      </Content>
      <DescriptionList
        isHorizontal
        isCompact
        horizontalTermWidthModifier={{ default: "18ch" }}
      >
        <DescriptionListGroup>
          <DescriptionListTerm>{t("terms.name")}</DescriptionListTerm>
          <DescriptionListDescription>
            {values.name.trim()}
          </DescriptionListDescription>
        </DescriptionListGroup>
        {capabilities.entityDescriptions && (
          <DescriptionListGroup>
            <DescriptionListTerm>{t("terms.description")}</DescriptionListTerm>
            <DescriptionListDescription>
              {values.description.trim() || (
                <EmptyTextMessage message={t("terms.none")} />
              )}
            </DescriptionListDescription>
          </DescriptionListGroup>
        )}
        {/* Without resolved skills no exclusion can be named or set. */}
        {capabilities.skillExclusions && capabilities.planSkillResolve && (
          <DescriptionListGroup>
            <DescriptionListTerm>
              {t("agentic.plan.reviewExcludedSkills")}
            </DescriptionListTerm>
            <DescriptionListDescription>
              <PlanSkillsSummary
                query={skillsQuery}
                stageTitles={stageTitles}
                excludedIds={values.excludedSkillIds}
                savedExcluded={savedExcluded}
              />
            </DescriptionListDescription>
          </DescriptionListGroup>
        )}
      </DescriptionList>
      <DetailSection title={t("agentic.plan.stages")}>
        <StagesTable
          aria-label={t("agentic.plan.stagesToReview")}
          rowIndexOffset={expandRowRanges.wizardReviewStages}
          rows={stageRows}
          agents={agents}
          models={models}
          isLoading={isLoadingAgentsOrModels}
        />
      </DetailSection>
    </DetailSections>
  );
};
