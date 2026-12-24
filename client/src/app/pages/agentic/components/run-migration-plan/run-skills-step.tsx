import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Content,
  ExpandableSection,
  Flex,
  FlexItem,
  Form,
  Stack,
  StackItem,
} from "@patternfly/react-core";
import accessibility from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { EntityId } from "@app/agentic";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import {
  EXPAND_ROW_RANGE_SIZE,
  expandRowRanges,
} from "@app/pages/agentic/components/expand-row-ranges";
import { LoadErrorAlert } from "@app/pages/agentic/components/load-error-alert";
import { RunModelField } from "@app/pages/agentic/components/run-model-field";
import { StageSkillsTable } from "@app/pages/agentic/components/stage-skills-table";

import { MENU_HEIGHT, inRunDialog } from "./run-dialog-elements";
import {
  RunTargetProfileField,
  hasUnchosenTargetProfile,
} from "./run-target-profile-field";
import { RunMigrationPlanState } from "./use-run-migration-plan";

const SECTION_ID = "run-migration-plan-skills";

type SkillsSection = RunMigrationPlanState["skills"]["sections"][number];

/**
 * One plan's section of the skills step. Each section needs its own ids and row
 * range, because PatternFly names a toggle by its row index.
 */
const PlanSkillsSection: React.FC<{
  state: RunMigrationPlanState;
  section: SkillsSection;
  index: number;
  isExpanded: boolean;
  onExpand: (isExpanded: boolean) => void;
}> = ({ state, section, index, isExpanded, onExpand }) => {
  const { t } = useTranslation();
  const { skills } = state;
  const id = `${SECTION_ID}-${index}`;
  const headingId = `${id}-heading`;
  const modelChoice = state.modelChoiceOf(section.plan);
  const body = section.isError ? (
    <LoadErrorAlert
      title={t("agentic.plan.skillsLoadFailed")}
      titleHeadingLevel="h4"
      onRetry={section.onRetry}
    >
      {t("agentic.execution.previewRunAnyway")}
    </LoadErrorAlert>
  ) : section.isEmpty ? (
    <NoDataEmptyState title={t("agentic.runWizard.noSkillsTitle")} />
  ) : (
    <StageSkillsTable
      id={id}
      skills={section.shown}
      context="run"
      applicationCount={section.rows.length}
      rowIndexOffset={
        expandRowRanges.runDialogSkills + index * EXPAND_ROW_RANGE_SIZE
      }
      include={
        section.canInclude
          ? {
              onChange: (skill, included) =>
                skills.setIncluded(section.plan.id, skill, included),
              isDisabled: skills.isLocked,
              isLocked: section.isPlanExcluded,
              label: (skill) =>
                t("agentic.runSkills.includeInRun", { skill: skill.name }),
            }
          : undefined
      }
      // A skill cleared here is said by its cleared box; the plan's own
      // exclusion is labelled, since its box is locked.
      excludedLabel={(entry) =>
        section.isPlanExcluded(entry)
          ? {
              text: t("agentic.runSkills.excludedByPlan"),
              tooltip: t("agentic.runSkills.excludedByPlanTooltip"),
            }
          : null
      }
      aria-label={t("agentic.runWizard.skillsOfPlan", {
        plan: section.plan.name,
      })}
      isLoading={section.isLoading}
      unavailableText={t("agentic.planDetail.skillsNotAvailable")}
    />
  );
  return (
    <ExpandableSection
      toggleWrapper="h3"
      toggleId={headingId}
      contentId={`${id}-content`}
      isExpanded={isExpanded}
      onToggle={(_event, expanded) => onExpand(expanded)}
      toggleContent={
        <Flex
          component="span"
          spaceItems={{ default: "spaceItemsSm" }}
          alignItems={{ default: "alignItemsBaseline" }}
        >
          <FlexItem component="span">{section.plan.name}</FlexItem>
          <FlexItem component="span">
            <Content component="small" className={textStyles.textColorSubtle}>
              {t("agentic.runWizard.planApplications", {
                count: section.rows.length,
              })}
            </Content>
          </FlexItem>
        </Flex>
      }
    >
      <Stack hasGutter>
        {modelChoice != null && (
          <Form onSubmit={(event) => event.preventDefault()}>
            <RunModelField
              {...modelChoice}
              id={`${id}-model`}
              maxMenuHeight={MENU_HEIGHT}
              menuAppendTo={inRunDialog}
              onSelect={(modelId) =>
                state.chooseModel(section.plan.id, modelId)
              }
            />
          </Form>
        )}
        <RunTargetProfileField
          id={`${id}-target-profile`}
          rows={section.rows}
          isFixed={skills.isLocked}
          onSelect={(targetProfileId) =>
            state.chooseTargetProfile(section.plan.id, targetProfileId)
          }
        />
        {body}
      </Stack>
    </ExpandableSection>
  );
};

/**
 * Step 2 of the Run migration plan wizard, "Skills": for each plan, the model
 * and target profile where there is a choice, and the skills its stages get,
 * with a box where a run can leave one out.
 */
export const RunSkillsStep: React.FC<{ state: RunMigrationPlanState }> = ({
  state,
}) => {
  const { t } = useTranslation();
  const { skills } = state;
  const { onShown, lastChange } = skills;
  React.useEffect(() => onShown(), [onShown]);
  // Open at first: the first plan, and any with a model or target profile to
  // choose.
  const [expandedIds, setExpandedIds] = React.useState<readonly EntityId[]>(
    () =>
      skills.sections
        .filter(
          ({ plan, rows }, index) =>
            index === 0 ||
            hasUnchosenTargetProfile(rows) ||
            state.isModelUnchosen(plan)
        )
        .map(({ plan }) => plan.id)
  );
  // Where no plan's skills could be read, the errors are all it says.
  const isAnyRead = skills.sections.some(({ isError }) => !isError);

  return (
    <Stack hasGutter>
      {isAnyRead && (
        <StackItem>
          <Content component="p">
            {!skills.canExclude
              ? t("agentic.runWizard.usesEverySkill")
              : state.isRerun
                ? t("agentic.runWizard.rerunKeeps")
                : skills.isLocked
                  ? t("agentic.runWizard.retryKeeps")
                  : t("agentic.runSkills.intro")}
          </Content>
          {skills.canExclude && !skills.isLocked && (
            <Content
              component="p"
              aria-live="polite"
              className={accessibility.screenReader}
            >
              {lastChange != null &&
                t(
                  lastChange.included
                    ? "agentic.runSkills.changeIncluded"
                    : "agentic.runSkills.changeExcluded",
                  { skill: lastChange.skill.name }
                )}
            </Content>
          )}
        </StackItem>
      )}
      {skills.sections.map((section, index) => (
        <StackItem key={section.plan.id}>
          <PlanSkillsSection
            state={state}
            section={section}
            index={index}
            isExpanded={expandedIds.includes(section.plan.id)}
            onExpand={(isOpen) =>
              setExpandedIds((current) =>
                isOpen
                  ? [...current, section.plan.id]
                  : current.filter((id) => id !== section.plan.id)
              )
            }
          />
        </StackItem>
      ))}
    </Stack>
  );
};
