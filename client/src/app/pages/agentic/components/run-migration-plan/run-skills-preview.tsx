import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Content,
  ExpandableSection,
  Stack,
  StackItem,
  Title,
} from "@patternfly/react-core";
import a11yStyles from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { EntityId, EntityRef } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { runDialogSkillsOffset } from "@app/pages/agentic/components/expand-row-ranges";
import { skillStagesText } from "@app/pages/agentic/components/stage-skills-groups";
import { StageSkillsTable } from "@app/pages/agentic/components/stage-skills-table";

import {
  isPlanExcludedRow,
  planExcludedSkillIds,
  runExclusionsToSend,
  withRunExclusions,
} from "./run-exclusions";
import { StartGroup } from "./start-groups";
import { RunGroupSkills } from "./use-run-group-skills";
import { useScrollIntoViewWhenExpanded } from "./use-scroll-into-view-when-expanded";

export interface RunSkillsPreviewProps {
  /** The runs Run starts (`groupReadyApplicationsByPlan`), in order. */
  groups: StartGroup[];
  /** Each group's skills (`useRunGroupSkills`), in the same order. */
  skills: RunGroupSkills[];
  /** The skills each plan run excludes on its own, by plan id. */
  excludedSkills: Readonly<Record<EntityId, readonly EntityId[]>>;
  /** How many skills Run excludes on its own, every plan run together. */
  excludedCount: number;
  onIncludeChange: (
    planId: EntityId,
    skill: EntityRef,
    included: boolean
  ) => void;
  /** "Use one migration plan for all applications" without a plan picked yet. */
  isPlanMissing: boolean;
  /** An application Run would start still needs a target profile. */
  isTargetProfileMissing: boolean;
  /** Opened to run a failed run again: the new run resolves the skills afresh. */
  isRerun: boolean;
  /** Run still sends some of the failed run's own exclusions. */
  hasRerunExclusions: boolean;
  isExpanded: boolean;
  onExpandedChange: (isExpanded: boolean) => void;
}

/**
 * Whether the dialog can report any plan run's skills: resolved by the
 * server (`planSkillResolve`) or from an application's migration view
 * (`applicationMigrations`). Without either the review would read
 * Unavailable as a whole, so the dialog leaves it out.
 */
export const canReviewRunSkills = () =>
  capabilities.planSkillResolve || capabilities.applicationMigrations;

/**
 * "Skills by stage" in the Run migration plan dialog:
 * what each stage's agent gets in each plan run Run starts, built
 * from the same groups as the start request, with an Include checkbox per
 * row. Clearing a skill excludes it from that plan run only, in every stage
 * and for every application; the plan's own exclusions stay. Collapsed
 * until asked for; the toggle reads as an action ("Review skills by stage")
 * and counts the run's exclusions. Opened, its stage groups are open; in a
 * plan run on 2 or more applications each application's Every stage group
 * starts collapsed. Opening it scrolls it to the top of the modal body, so
 * the table is what the user sees (not when it only asks for a plan or a
 * target profile). Names are plain text: a link would close the dialog and
 * lose its choices. Loading and errors never block Run.
 */
export const RunSkillsPreview: React.FC<RunSkillsPreviewProps> = ({
  groups,
  skills,
  excludedSkills,
  excludedCount,
  onIncludeChange,
  isPlanMissing,
  isTargetProfileMissing,
  isRerun,
  hasRerunExclusions,
  isExpanded,
  onExpandedChange,
}) => {
  const { t } = useTranslation();
  const isSeveral = groups.length > 1;

  // Opened by the user (not by default): bring the section to the top of
  // the modal body. Below the run options it would otherwise open under the
  // footer, as if nothing happened. Not when it only asks for a plan or a
  // target profile: the selects it points to are above.
  const { ref: sectionRef, requestScroll } =
    useScrollIntoViewWhenExpanded<HTMLDivElement>(
      isExpanded,
      skills.some((group) => group.isLoading)
    );

  // One paragraph, like the wizard's Skills step. The "Every stage:
  // {application}" titles say which skills go to one application only.
  // Clearing a skill is offered only where a run can exclude one.
  const intro = [
    capabilities.skillExclusions ? t("agentic.runSkills.intro") : null,
    isRerun ? t("agentic.execution.previewRerun") : null,
    isRerun && hasRerunExclusions ? t("agentic.runSkills.rerunExcluded") : null,
  ]
    .filter((sentence): sentence is string => sentence != null)
    .join(" ");

  return (
    <div ref={sectionRef}>
      <ExpandableSection
        toggleId="migration-preflight-skills-toggle"
        contentId="migration-preflight-skills"
        toggleText={
          excludedCount > 0
            ? t("agentic.runSkills.toggleExcluded", { count: excludedCount })
            : t("agentic.runSkills.toggle")
        }
        isExpanded={isExpanded}
        onToggle={(_event, expanded) => {
          requestScroll(expanded && !isPlanMissing && !isTargetProfileMissing);
          onExpandedChange(expanded);
        }}
      >
        {isExpanded && (
          <Stack hasGutter>
            {isPlanMissing || isTargetProfileMissing ? (
              <StackItem>
                <Content component="p">
                  {isPlanMissing
                    ? t("agentic.execution.previewSelectPlan")
                    : t("agentic.runSkills.previewSelectProfile")}
                </Content>
              </StackItem>
            ) : (
              <>
                {intro !== "" && (
                  <StackItem>
                    <Content
                      component="p"
                      className={textStyles.textColorSubtle}
                    >
                      {intro}
                    </Content>
                  </StackItem>
                )}
                {groups.map((group, index) => (
                  <StackItem key={group.plan.id}>
                    <RunGroupPreview
                      group={group}
                      resolution={skills[index]}
                      excludedIds={excludedSkills[group.plan.id] ?? []}
                      onIncludeChange={(skill, included) =>
                        onIncludeChange(group.plan.id, skill, included)
                      }
                      isSeveral={isSeveral}
                      rowIndexOffset={runDialogSkillsOffset(index)}
                    />
                  </StackItem>
                ))}
              </>
            )}
          </Stack>
        )}
      </ExpandableSection>
    </div>
  );
};

/**
 * One plan run's table, with the run's exclusions marked on the plan's and
 * a polite live line for screen readers: after a change, that change and
 * the run's total. Sighted users see the toggle's count and the row labels.
 */
const RunGroupPreview: React.FC<{
  group: StartGroup;
  resolution: RunGroupSkills;
  excludedIds: readonly EntityId[];
  onIncludeChange: (skill: EntityRef, included: boolean) => void;
  isSeveral: boolean;
  rowIndexOffset: number;
}> = ({
  group,
  resolution,
  excludedIds,
  onIncludeChange,
  isSeveral,
  rowIndexOffset,
}) => {
  const { t } = useTranslation();
  const { skills, isLoading, isError, onRetry } = resolution;
  // The last change, for the live line, with the skills it was made on:
  // once the run resolves anew it is no longer said.
  const [lastChange, setLastChange] = React.useState<{
    skill: EntityRef;
    included: boolean;
    on: typeof skills;
  }>();

  const title = t("agentic.execution.previewRunTitle", {
    plan: group.plan.name,
    count: group.applications.length,
  });
  // Without run exclusions the table only shows what each stage gets.
  const canInclude =
    capabilities.skillExclusions && skills != null && !isLoading && !isError;
  const isPlanExcluded = isPlanExcludedRow(
    skills != null ? planExcludedSkillIds(skills) : new Set()
  );
  const shown =
    skills != null ? withRunExclusions(skills, excludedIds) : undefined;
  const changeText =
    lastChange != null && lastChange.on === skills && shown != null
      ? t(
          lastChange.included
            ? "agentic.plan.skillChangeIncluded"
            : "agentic.plan.skillChangeExcluded",
          {
            skill: lastChange.skill.name,
            stages:
              skillStagesText(t, shown, lastChange.skill.id) ??
              t("agentic.plan.stagesListEvery"),
          }
        )
      : undefined;
  const excludedTotal = runExclusionsToSend(skills, excludedIds).length;
  const totalText = t("agentic.runSkills.excludedTotal", {
    count: excludedTotal,
  });
  // Empty until a change, and always mounted, so the change is announced.
  const liveText = changeText != null ? `${changeText} ${totalText}` : "";

  return (
    <Stack hasGutter>
      {isSeveral && (
        <StackItem>
          <Title headingLevel="h2" size="md">
            {title}
          </Title>
        </StackItem>
      )}
      <StackItem>
        <div aria-live="polite" className={a11yStyles.screenReader}>
          {liveText}
        </div>
        <StageSkillsTable
          skills={shown}
          context="run"
          // The review is already the "show me" gesture, so the stage
          // groups are open. With 2 or more applications each one's Every
          // stage group starts collapsed and shows its skill count: the
          // dialog is a small box, unlike the plan run page.
          defaultExpanded={group.applications.length > 1 ? "stages" : "all"}
          groupHeadingLevel={isSeveral ? "h3" : "h2"}
          rowIndexOffset={rowIndexOffset}
          include={
            canInclude
              ? {
                  onChange: (skill, included) => {
                    setLastChange({ skill, included, on: skills });
                    onIncludeChange(skill, included);
                  },
                  isLocked: isPlanExcluded,
                  // One decision per skill: clearing any row clears them all.
                  label: (skill) =>
                    t("agentic.runSkills.includeInRun", { skill: skill.name }),
                }
              : undefined
          }
          excludedLabel={(entry) =>
            isPlanExcluded(entry)
              ? {
                  text: t("agentic.runSkills.excludedByPlan"),
                  tooltip: t("agentic.runSkills.excludedByPlanTooltip"),
                }
              : { text: t("agentic.runSkills.excludedForRun") }
          }
          unavailableText={t("agentic.execution.previewSkillsUnavailable")}
          aria-label={
            isSeveral
              ? t("agentic.execution.previewTableLabel", {
                  plan: group.plan.name,
                })
              : t("agentic.stageSkills.title")
          }
          isLoading={isLoading}
          isError={isError}
          errorBody={t("agentic.execution.previewRunAnyway")}
          onRetry={onRetry}
        />
      </StackItem>
    </Stack>
  );
};
