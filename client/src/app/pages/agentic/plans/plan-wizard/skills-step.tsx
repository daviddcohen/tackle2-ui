import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Content,
  Skeleton,
  Stack,
  StackItem,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { EntityId, EntityRef } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { PlanSkillsQuery } from "@app/queries/agentic";

import { expandRowRanges } from "../../components/expand-row-ranges";
import { PlanSkillsSection } from "../../components/plan-skills-section";
import { skillStagesText } from "../../components/stage-skills-groups";
import { StageSkillsTable } from "../../components/stage-skills-table";

import {
  DraftStageTitle,
  draftSkillsByStage,
  excludedDraftSkills,
} from "./plan-skills";

export interface SkillsStepProps {
  query: PlanSkillsQuery;
  /** The request's stages, in order: the group titles. */
  stageTitles: DraftStageTitle[];
  /**
   * Target profiles use the plan (an edit of a plan they use): Every stage
   * holds their skills and their archetypes'.
   */
  hasTargetProfiles: boolean;
  excludedIds: EntityId[];
  onIncludeChange: (skill: EntityRef, included: boolean) => void;
  isEdit: boolean;
}

/**
 * The Skills step: Skills by stage for the draft, each stage then
 * Every stage, with an Include checkbox per row when the server stores
 * exclusions. An exclusion is per plan: clearing a skill clears it in every
 * stage that has it. A live line names the last change and its stages, then
 * the total. Loading or failing never blocks Next or Save.
 */
export const SkillsStep: React.FC<SkillsStepProps> = ({
  query,
  stageTitles,
  hasTargetProfiles,
  excludedIds,
  onIncludeChange,
  isEdit,
}) => {
  const { t } = useTranslation();
  const canExclude = capabilities.skillExclusions;
  // The last change, for the live line; cleared when the draft resolves anew.
  const [lastChange, setLastChange] = React.useState<{
    skill: EntityRef;
    included: boolean;
  }>();
  const resolved = query.skillsByStage;
  React.useEffect(() => setLastChange(undefined), [resolved]);

  // The intro points at the rows, so it shows only while they load and with
  // the table, not in the error states. The plan page's Every stage note
  // follows its first sentence; without target profile plans there is no
  // such note to give.
  const intro = (
    <StackItem>
      <Content component="p" className={textStyles.textColorSubtle}>
        {[
          t("agentic.plan.skillsIntroStages"),
          ...(capabilities.targetProfilePlans
            ? [
                hasTargetProfiles
                  ? t("agentic.stageSkills.everyStagePlanNote")
                  : t("agentic.stageSkills.everyStageNoPath"),
              ]
            : []),
          ...(canExclude ? [t("agentic.plan.skillsIntroExclusions")] : []),
        ].join(" ")}
      </Content>
    </StackItem>
  );
  const unavailableBody = isEdit
    ? t("agentic.plan.skillsNotAvailableEdit")
    : t("agentic.plan.skillsNotAvailableCreate");

  return (
    <PlanSkillsSection
      query={query}
      loading={
        <Stack hasGutter>
          {intro}
          <StackItem>
            <Content component="p">{t("agentic.plan.loadingSkills")}</Content>
          </StackItem>
          {/* The sentence above is the loading text; the skeletons stay silent. */}
          {[0, 1, 2, 3].map((line) => (
            <StackItem key={line}>
              <Skeleton height="1.5rem" />
            </StackItem>
          ))}
        </Stack>
      }
      // A server without the resolve endpoint: retrying cannot help, so the
      // step says so once, with no retry. The plan can still be saved.
      unavailable={
        <Alert
          variant="info"
          isInline
          isPlain
          title={t("agentic.plan.skillsNotAvailable")}
        >
          {unavailableBody}
        </Alert>
      }
      errorBody={(hasRetryFailed) =>
        // Without exclusions there are none to keep or set later.
        !canExclude
          ? unavailableBody
          : hasRetryFailed
            ? isEdit
              ? t("agentic.plan.skillsStillLoadFailedEdit")
              : t("agentic.plan.skillsStillLoadFailedCreate")
            : isEdit
              ? t("agentic.plan.skillsLoadFailedEdit")
              : t("agentic.plan.skillsLoadFailedCreate")
      }
    >
      {(skills, resultRef) => {
        const draft = draftSkillsByStage(skills, stageTitles, excludedIds);
        const hasLiveLine = canExclude && draft.stages.length > 0;
        const excludedCount = excludedDraftSkills(draft, excludedIds).length;
        const changeText =
          lastChange != null
            ? t(
                lastChange.included
                  ? "agentic.plan.skillChangeIncluded"
                  : "agentic.plan.skillChangeExcluded",
                {
                  skill: lastChange.skill.name,
                  stages:
                    skillStagesText(t, draft, lastChange.skill.id) ??
                    t("agentic.plan.stagesListEvery"),
                }
              )
            : undefined;
        const totalText = t("agentic.plan.skillsExcludedTotal", {
          count: excludedCount,
        });
        return (
          <Stack hasGutter>
            {intro}
            {hasLiveLine && (
              <StackItem>
                <div ref={resultRef} tabIndex={-1}>
                  <Content component="p" aria-live="polite">
                    {changeText != null
                      ? `${changeText} ${totalText}`
                      : totalText}
                  </Content>
                </div>
              </StackItem>
            )}
            <StackItem>
              <div ref={hasLiveLine ? undefined : resultRef} tabIndex={-1}>
                <StageSkillsTable
                  skills={draft}
                  context="plan"
                  include={
                    canExclude
                      ? {
                          onChange: (skill, included) => {
                            setLastChange({ skill, included });
                            onIncludeChange(skill, included);
                          },
                        }
                      : undefined
                  }
                  groupHeadingLevel="h2"
                  rowIndexOffset={expandRowRanges.wizardSkills}
                  aria-label={t("agentic.stageSkills.title")}
                />
              </div>
            </StackItem>
          </Stack>
        );
      }}
    </PlanSkillsSection>
  );
};
