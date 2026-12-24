import * as React from "react";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertActionLink,
  Label,
  LabelGroup,
  Skeleton,
  Stack,
  StackItem,
  useWizardContext,
} from "@patternfly/react-core";

import { EntityId, EntityRef } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { PlanSkillsQuery, planSkillsState } from "@app/queries/agentic";

import {
  DetailFacts,
  DetailFactsProps,
  DetailSection,
  DetailSections,
} from "../../components/detail-section";
import { expandRowRanges } from "../../components/expand-row-ranges";
import { skillStagesText } from "../../components/stage-skills-groups";
import { StagesTable } from "../components/stages-table";

import {
  DraftStageTitle,
  draftSkillsByStage,
  excludedDraftSkills,
} from "./plan-skills";
import {
  TargetProfileChoice,
  targetProfileLabel,
} from "./target-profiles-field";
import type { EditableStepId, PlanWizardForm } from "./use-plan-wizard-form";

const PROFILE_LABELS = 3;

const TargetProfileLabels: React.FC<{
  choices: TargetProfileChoice[];
  "aria-label": string;
}> = ({ choices, "aria-label": ariaLabel }) => {
  const { t } = useTranslation();
  return (
    <LabelGroup
      aria-label={ariaLabel}
      isCompact
      numLabels={PROFILE_LABELS}
      collapsedText={t("terms.moreCount", {
        count: choices.length - PROFILE_LABELS,
      })}
      expandedText={t("terms.showLess")}
    >
      {choices.map((choice) => (
        <Label
          key={choice.id}
          variant="outline"
          isCompact
          textMaxWidth="min(40ch, calc(50vw - 3rem))"
        >
          {targetProfileLabel(t, choice)}
        </Label>
      ))}
    </LabelGroup>
  );
};

const byCurrentPlan = (
  moved: { choice: TargetProfileChoice; from: EntityRef }[]
) => {
  const groups = new Map<
    EntityId,
    { plan: EntityRef; choices: TargetProfileChoice[] }
  >();
  moved.forEach(({ choice, from }) => {
    const group = groups.get(from.id);
    if (group != null) group.choices.push(choice);
    else groups.set(from.id, { plan: from, choices: [choice] });
  });
  return [...groups.values()];
};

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

/**
 * Undefined when there is nothing to list: an exclusion of a skill that no
 * stage gets any more is not saved.
 */
const excludedSkillsValue = (
  t: TFunction,
  query: PlanSkillsQuery,
  stageTitles: DraftStageTitle[],
  excludedIds: EntityId[]
) => {
  if (excludedIds.length === 0) return undefined;
  if (planSkillsState(query) === "loading") {
    return (
      <Skeleton
        width="12rem"
        screenreaderText={t("agentic.plan.loadingSkillsShort")}
      />
    );
  }
  if (planSkillsState(query) !== "ready" || query.skillsByStage == null) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  const draft = draftSkillsByStage(
    query.skillsByStage,
    stageTitles,
    excludedIds
  );
  const excluded = excludedDraftSkills(draft, excludedIds);
  if (excluded.length === 0) return undefined;
  return (
    <Stack>
      {excluded.map((skill) => {
        const stages = skillStagesText(t, draft, skill.id);
        return (
          <StackItem key={skill.id}>
            {stages != null
              ? t("agentic.plan.reviewExcludedSkill", {
                  skill: skill.name,
                  stages,
                })
              : skill.name}
          </StackItem>
        );
      })}
    </Stack>
  );
};

export interface ReviewStepProps {
  form: PlanWizardForm;
  /** This alert says why Save waits. */
  agentsLoadError?: React.ReactNode;
  stepNames: Record<EditableStepId, string>;
}

export const ReviewStep: React.FC<ReviewStepProps> = ({
  form,
  agentsLoadError,
  stepNames,
}) => {
  const { t } = useTranslation();
  const { goToStepById } = useWizardContext();
  const {
    values,
    agentsAndModels,
    pickedTargetProfiles,
    removedTargetProfiles,
    invalidStepId,
    requestedStepId,
    clearRequestedStep,
  } = form;
  const hasTargetProfilesError =
    form.canAssignTargetProfiles && form.targetProfiles.isError;
  // Saving moves these profiles from the plans that they use now.
  const moved = form.addedTargetProfiles.flatMap((choice) =>
    choice.otherPlan != null ? [{ choice, from: choice.otherPlan }] : []
  );
  React.useEffect(() => {
    if (requestedStepId != null) {
      goToStepById(requestedStepId);
      clearRequestedStep();
    }
  }, [requestedStepId, goToStepById, clearRequestedStep]);

  const facts: DetailFactsProps["facts"] = [
    [t("terms.name"), values.name.trim()],
  ];
  if (capabilities.entityDescriptions && values.description.trim() !== "") {
    facts.push([t("terms.description"), values.description.trim()]);
  }
  if (pickedTargetProfiles.length > 0 || hasTargetProfilesError) {
    facts.push([
      t("agentic.plan.targetProfilesField.label"),
      <React.Fragment key="targetProfiles">
        {pickedTargetProfiles.length > 0 && (
          <TargetProfileLabels
            aria-label={t("agentic.plan.targetProfilesField.label")}
            choices={pickedTargetProfiles}
          />
        )}
        {hasTargetProfilesError && (
          <EmptyTextMessage
            message={t("agentic.plan.targetProfilesField.loadFailed")}
          />
        )}
      </React.Fragment>,
    ]);
  }
  const excludedSkills = capabilities.skillExclusions
    ? excludedSkillsValue(
        t,
        form.skillsQuery,
        form.stageTitles,
        values.excludedSkillIds
      )
    : undefined;
  if (excludedSkills != null) {
    facts.push([t("agentic.plan.reviewExcludedSkills"), excludedSkills]);
  }

  return (
    <DetailSections>
      {agentsLoadError}
      {invalidStepId != null && (
        <InvalidStepAlert
          stepId={invalidStepId}
          stepName={stepNames[invalidStepId]}
        />
      )}
      {removedTargetProfiles.length > 0 && (
        <Alert
          isInline
          isPlain
          variant="warning"
          component="h3"
          title={t("agentic.plan.targetProfilesField.removes", {
            count: removedTargetProfiles.length,
          })}
        >
          <TargetProfileLabels
            aria-label={t("agentic.plan.targetProfilesField.removes", {
              count: removedTargetProfiles.length,
            })}
            choices={removedTargetProfiles}
          />
        </Alert>
      )}
      {moved.length > 0 && (
        <Alert
          isInline
          isPlain
          variant="warning"
          component="h3"
          title={t("agentic.plan.targetProfilesField.moves", {
            count: moved.length,
          })}
        >
          <DetailFacts
            facts={byCurrentPlan(moved).map(({ plan, choices }) => {
              const uses = t("agentic.plan.targetProfilesField.usesPlan", {
                plan: plan.name,
              });
              return [
                uses,
                <TargetProfileLabels
                  key={plan.id}
                  aria-label={uses}
                  choices={choices}
                />,
                { key: plan.id },
              ];
            })}
          />
        </Alert>
      )}
      <DetailFacts facts={facts} />
      <DetailSection title={t("terms.stages")} headingLevel="h3">
        <StagesTable
          aria-label={t("agentic.plan.stagesToReview")}
          rowIndexOffset={expandRowRanges.wizardReviewStages}
          rows={form.stageFields.map((field, index) => ({
            key: field.formKey,
            ...values.stages[index],
          }))}
          agents={agentsAndModels.agents}
          models={agentsAndModels.models}
          isLoading={agentsAndModels.isLoading}
        />
      </DetailSection>
    </DetailSections>
  );
};
