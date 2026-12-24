import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Content,
  Form,
  FormGroup,
  FormHelperText,
  Grid,
  GridItem,
  HelperText,
  HelperTextItem,
  Modal,
  Wizard,
  WizardHeader,
  WizardStep,
} from "@patternfly/react-core";

import { EntityRef } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Ref } from "@app/api/models";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";

import { LoadErrorAlert } from "../load-error-alert";
import { useModalLayerEscape } from "../modal-layer-escape";
import { TargetBranchField } from "../target-branch-field";

import { NotStartedAlert } from "./not-started-alert";
import { RunApplicationsTable } from "./run-applications-table";
import {
  APPLICATIONS_STEP_ID,
  NEXT_WAITS_ID,
  RUN_DIALOG_ID,
} from "./run-dialog-elements";
import { RunReviewStep } from "./run-review-step";
import { RunAgainRun } from "./run-row-plans";
import { RunSkillsStep } from "./run-skills-step";
import { NextStepFooter, RunStepFooter } from "./run-step-footers";
import { useRunCandidates } from "./use-run-candidates";
import { useRunMigrationPlan } from "./use-run-migration-plan";
import { OnStartRuns } from "./use-start-migrations";

const TITLE_ID = "run-migration-plan-title";
const PLAN_HELPER_ID = "run-migration-plan-plan-helper";
const BRANCH_FIELD_ID = "run-migration-plan-target-branch";
const SKILLS_STEP_ID = "run-migration-plan-step-skills";
const REVIEW_STEP_ID = "run-migration-plan-step-review";

/**
 * "Run migration plan": step 1 chooses the applications, their plans and the
 * target branch, step 2 the model, target profile and skills of each plan, and
 * step 3 sums up what Run starts.
 *
 * One Wizard from the first render, so focus stays where the Modal puts it
 * while the data is read. Mount it only while open: every opening starts from a
 * fresh form.
 */
export const RunMigrationPlanModal: React.FC<{
  /** The candidates; undefined: every application of the inventory. */
  applications?: Ref[];
  /** Opened from this plan's page: the plan is fixed. */
  plan?: EntityRef;
  /** Run again: what each application's earlier run ran. */
  rerun?: ReadonlyMap<number, RunAgainRun>;
  isStarting?: boolean;
  /** While a start is going: the applications settled, of its total. */
  progress?: { done: number; total: number };
  onClose: () => void;
  onStart: OnStartRuns;
}> = ({
  applications,
  plan,
  rerun,
  isStarting = false,
  progress,
  onClose,
  onStart,
}) => {
  const { t } = useTranslation();
  const candidates = useRunCandidates(applications, {
    isPlanGiven: plan != null || rerun != null,
  });
  // The dialog must stay open, with its focus trap, while runs are created: it
  // then says which did not start.
  const layerEscape = useModalLayerEscape({
    onClose,
    isBusy: isStarting,
    modalId: RUN_DIALOG_ID,
  });
  const state = useRunMigrationPlan({
    candidates,
    plan,
    rerun,
    preselect:
      applications != null
        ? "ready"
        : capabilities.targetProfilePlans
          ? "linked"
          : "none",
    isStarting,
    onStart,
  });
  const {
    form,
    hasOwnPlans,
    isShown,
    isLocked,
    rows,
    runningRows,
    rerunPlanNames,
    blockerText,
  } = state;
  const canContinue = isShown && form.formState.isValid && state.isRunnable;
  // A plan that cannot run says so itself: no tick would help.
  const waitsText =
    !isShown || !state.isNoneRunning || blockerText != null
      ? undefined
      : hasOwnPlans
        ? t("agentic.runWizard.choosePlanToRun")
        : t("agentic.runWizard.selectApplications");
  const canRun = canContinue && !state.isModelMissing;
  // What the later steps wait for: a plan can stop being runnable meanwhile, or
  // a model is still to be chosen.
  const laterWaitsText =
    blockerText ??
    waitsText ??
    (state.isModelMissing ? t("agentic.agent.selectModel") : undefined);
  const branchState = form.getFieldState("targetBranch", form.formState);
  // The line and the errors that keep Next unavailable, as they are shown.
  const nextDescribedBy = [
    waitsText != null && NEXT_WAITS_ID,
    blockerText != null && PLAN_HELPER_ID,
    !isLocked &&
      branchState.error != null &&
      (branchState.isDirty || branchState.isTouched) &&
      `${BRANCH_FIELD_ID}-helper`,
  ].filter((id): id is string => typeof id === "string");
  const footer = {
    isStarting,
    // Once a run started, "Cancel" would suggest that it stops the run.
    closeText: isLocked ? t("actions.close") : t("actions.cancel"),
    // Closing while the runs are created would hide whether they started.
    onClose: () => {
      if (!isStarting) onClose();
    },
  };
  return (
    <Modal
      {...layerEscape}
      isOpen
      variant="large"
      // At PatternFly's large (70rem) a row wraps, and ten rows no longer
      // fit the screen.
      width="85rem"
      position="top"
      // PatternFly's xl spacer from 75rem would take the room ten rows need
      // at 1440x900.
      positionOffset="var(--pf-t--global--spacer--sm)"
      focusTrapId={RUN_DIALOG_ID}
      aria-labelledby={TITLE_ID}
    >
      {/* As tall as its content rather than PatternFly's fixed height: a long
          list needs no scrolling box, a short one leaves no empty space. */}
      <Wizard
        height="auto"
        onClose={footer.onClose}
        header={
          <WizardHeader
            titleId={TITLE_ID}
            title={t("agentic.execution.startMigration")}
            onClose={footer.onClose}
            closeButtonAriaLabel={t("actions.close")}
          />
        }
      >
        <WizardStep
          id={APPLICATIONS_STEP_ID}
          name={t("agentic.runWizard.stepApplications")}
          isDisabled={isStarting}
          footer={
            <NextStepFooter
              {...footer}
              hasBack={false}
              canContinue={canContinue}
              describedBy={nextDescribedBy.join(" ") || undefined}
              waitsText={waitsText}
              statusText={
                isShown && hasOwnPlans && !isLocked && rows.length > 1
                  ? t("agentic.runWizard.havePlan", {
                      count: runningRows.length,
                      total: rows.length,
                    })
                  : undefined
              }
            />
          }
        >
          {candidates.isError ? (
            <AgenticFetchError
              error={candidates.error}
              onRetry={candidates.retry}
            />
          ) : !isShown ? (
            <AppPlaceholder />
          ) : (
            <>
              {state.hasNotStarted && (
                <NotStartedAlert
                  count={state.notStartedCount}
                  canRetry={state.canStartAny}
                  startedId={isLocked ? state.startId : undefined}
                  onClose={onClose}
                />
              )}
              {state.areTargetProfilesUnread && (
                <LoadErrorAlert
                  title={t("agentic.plan.targetProfilesField.loadFailed")}
                  titleHeadingLevel="h2"
                />
              )}
              {/* Only Next and Run move on: Enter in the table's filter must not. */}
              <Form onSubmit={(event) => event.preventDefault()}>
                {/* One grid, so its gutter (not the form's wider gap) spaces
                    the fields and the table, and ten rows fit. */}
                <Grid hasGutter>
                  {!hasOwnPlans && (
                    <GridItem lg={6}>
                      <FormGroup
                        label={t("agentic.entity.migrationPlan")}
                        role="group"
                      >
                        <Content component="p">
                          {plan?.name ??
                            (rerunPlanNames.length === 1
                              ? rerunPlanNames[0]
                              : t("agentic.runWizard.planCount", {
                                  count: rerunPlanNames.length,
                                }))}
                        </Content>
                        {blockerText != null && (
                          <FormHelperText id={PLAN_HELPER_ID}>
                            <HelperText>
                              <HelperTextItem variant="error">
                                {blockerText}
                              </HelperTextItem>
                            </HelperText>
                          </FormHelperText>
                        )}
                      </FormGroup>
                    </GridItem>
                  )}
                  <GridItem lg={6}>
                    {isLocked ? (
                      <FormGroup
                        label={t("agentic.execution.targetBranch")}
                        role="group"
                      >
                        <Content component="p">{state.targetBranch}</Content>
                      </FormGroup>
                    ) : (
                      <TargetBranchField
                        control={form.control}
                        name="targetBranch"
                        fieldId={BRANCH_FIELD_ID}
                        // No helper: its errors say when a branch cannot be used.
                        description={null}
                      />
                    )}
                  </GridItem>
                  <GridItem>
                    <RunApplicationsTable state={state} />
                  </GridItem>
                </Grid>
              </Form>
            </>
          )}
        </WizardStep>
        <WizardStep
          id={SKILLS_STEP_ID}
          name={t("agentic.runWizard.stepSkills")}
          isDisabled={!canContinue || isStarting}
          footer={
            <NextStepFooter
              {...footer}
              canContinue={canRun}
              describedBy={laterWaitsText != null ? NEXT_WAITS_ID : undefined}
              waitsText={laterWaitsText}
            />
          }
        >
          <RunSkillsStep state={state} />
        </WizardStep>
        <WizardStep
          id={REVIEW_STEP_ID}
          name={t("terms.review")}
          isDisabled={!canRun}
          footer={
            <RunStepFooter
              {...footer}
              canRun={canRun}
              waitsText={laterWaitsText}
              progress={progress}
              runCount={runningRows.length}
              onRun={state.start}
            />
          }
        >
          <RunReviewStep state={state} />
        </WizardStep>
      </Wizard>
    </Modal>
  );
};
