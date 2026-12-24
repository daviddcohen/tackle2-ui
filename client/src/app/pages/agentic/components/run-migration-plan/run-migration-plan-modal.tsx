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
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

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
import { APPLICATIONS_STEP_ID, RUN_DIALOG_ID } from "./run-dialog-elements";
import { RunPlanStep } from "./run-plan-step";
import { RunReviewStep } from "./run-review-step";
import { RunAgainRun } from "./run-row-plans";
import { RunSkillsStep } from "./run-skills-step";
import {
  ApplicationsStepFooter,
  NextStepFooter,
  RunStepFooter,
} from "./run-step-footers";
import { useRunCandidates } from "./use-run-candidates";
import { useRunMigrationPlan } from "./use-run-migration-plan";
import { OnStartRuns } from "./use-start-migrations";

const TITLE_ID = "run-migration-plan-title";
const PLAN_STEP_ID = "run-migration-plan-step-plan";
const PLAN_HELPER_ID = "run-migration-plan-plan-helper";
const BRANCH_FIELD_ID = "run-migration-plan-target-branch";
const SKILLS_STEP_ID = "run-migration-plan-step-skills";
const REVIEW_STEP_ID = "run-migration-plan-step-review";

/**
 * "Run migration plan": Applications chooses the applications, their plans and
 * the target branch, Skills the target profile and skills of each plan, and
 * Review sums up what Run starts. For several applications of the inventory a
 * step before them asks for the target branch and whether one plan is for all;
 * Applications then shows only for plans of their own.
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
  const hasPlanStep =
    plan == null && rerun == null && (applications?.length ?? 0) > 1;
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
    hasPlanStep,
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
    planChoice,
    isShown,
    isLocked,
    runningRows,
    withoutPlanRows,
    rerunPlanNames,
    blockerText,
    branchError,
  } = state;
  const isBranchReady =
    isShown && form.formState.isValid && branchError == null;
  const canContinue = isBranchReady && state.isRunnable;
  // A plan that cannot run says so itself: no tick would help.
  const waitsText =
    !isShown || !state.isNoneRunning || blockerText != null
      ? undefined
      : planChoice?.isOnePlan
        ? t("agentic.runWizard.noneWillRun")
        : hasOwnPlans
          ? t("agentic.runWizard.assignPlanToRun")
          : t("agentic.runWizard.selectApplications");
  // What the later steps wait for: a plan can stop being runnable meanwhile.
  const laterWaitsText = blockerText ?? waitsText;
  const branchState = form.getFieldState("targetBranch", form.formState);
  // The errors that keep Next unavailable, as they are shown.
  const errorIds = [
    blockerText != null && PLAN_HELPER_ID,
    !isLocked &&
      (branchError != null ||
        (branchState.error != null &&
          (branchState.isDirty || branchState.isTouched))) &&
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
  // Once a run started, the first step's answers stay.
  const showsPlanStep = hasPlanStep && !isLocked;
  const hasApplicationsStep =
    !hasPlanStep || planChoice?.isOnePlan === false || state.hasNotStarted;
  // On the first step the answer can change: from there the step list must not
  // pass by the applications.
  const [isOnPlanStep, setOnPlanStep] = React.useState(hasPlanStep);
  const isTableNext = isOnPlanStep && hasApplicationsStep;
  const loadingOrError = candidates.isError ? (
    <AgenticFetchError error={candidates.error} onRetry={candidates.retry} />
  ) : !isShown ? (
    <AppPlaceholder />
  ) : undefined;
  const targetProfilesAlert = state.areTargetProfilesUnread && (
    <LoadErrorAlert
      title={t("agentic.plan.targetProfilesField.loadFailed")}
      titleHeadingLevel="h2"
    />
  );
  const targetBranchField = (
    <TargetBranchField
      control={form.control}
      name="targetBranch"
      fieldId={BRANCH_FIELD_ID}
      check={{ error: branchError }}
      // No helper: its errors say when a branch cannot be used.
      description={null}
    />
  );
  return (
    <Modal
      {...layerEscape}
      isOpen
      variant="large"
      focusTrapId={RUN_DIALOG_ID}
      aria-labelledby={TITLE_ID}
    >
      <Wizard
        onClose={footer.onClose}
        onStepChange={(_event, { id }) => {
          setOnPlanStep(id === PLAN_STEP_ID);
          state.putInOrder();
        }}
        // The step list opens only what Next has reached: the first step's
        // choice comes before it, and Next asks about applications without a
        // plan.
        isVisitRequired={hasPlanStep || withoutPlanRows.length > 0}
        header={
          <WizardHeader
            titleId={TITLE_ID}
            title={t("agentic.execution.startMigration")}
            description={
              hasPlanStep
                ? t("agentic.runWizard.planApplications", {
                    count: applications?.length,
                  })
                : undefined
            }
            onClose={footer.onClose}
            closeButtonAriaLabel={t("actions.close")}
          />
        }
      >
        {hasPlanStep && (
          <WizardStep
            id={PLAN_STEP_ID}
            name={t("agentic.entity.migrationPlan")}
            isHidden={!showsPlanStep}
            isDisabled={isStarting}
            footer={
              <NextStepFooter
                {...footer}
                hasBack={false}
                canContinue={
                  planChoice?.isOnePlan
                    ? canContinue
                    : isBranchReady && planChoice != null
                }
                errorIds={errorIds}
                waitsText={planChoice?.isOnePlan ? waitsText : undefined}
              />
            }
          >
            {loadingOrError ?? (
              <>
                {targetProfilesAlert}
                <RunPlanStep state={state}>{targetBranchField}</RunPlanStep>
              </>
            )}
          </WizardStep>
        )}
        <WizardStep
          id={APPLICATIONS_STEP_ID}
          name={
            hasPlanStep
              ? t("terms.applications")
              : t("agentic.runWizard.stepApplications")
          }
          isHidden={!hasApplicationsStep}
          isDisabled={isStarting || (hasPlanStep && !isBranchReady)}
          footer={
            <ApplicationsStepFooter
              {...footer}
              hasBack={showsPlanStep}
              canContinue={canContinue}
              errorIds={errorIds}
              waitsText={waitsText}
              withoutPlanCount={withoutPlanRows.length}
              runCount={runningRows.length}
              onGoBack={state.showFromTop}
            />
          }
        >
          {loadingOrError ?? (
            <>
              {state.hasNotStarted && (
                <NotStartedAlert
                  count={state.notStartedCount}
                  canRetry={state.canStartAny}
                  startedId={isLocked ? state.startId : undefined}
                  onClose={onClose}
                />
              )}
              {targetProfilesAlert}
              {!showsPlanStep && (
                <Form
                  className={spacing.mbMd}
                  isHorizontal={hasOwnPlans}
                  // Only Next and Run move on: Enter in the target branch must not.
                  onSubmit={(event) => event.preventDefault()}
                >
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
                    <GridItem lg={hasOwnPlans ? undefined : 6}>
                      {isLocked ? (
                        <FormGroup
                          label={t("agentic.execution.targetBranch")}
                          role="group"
                          hasNoPaddingTop
                        >
                          <Content component="p">{state.targetBranch}</Content>
                        </FormGroup>
                      ) : (
                        targetBranchField
                      )}
                    </GridItem>
                  </Grid>
                </Form>
              )}
              <RunApplicationsTable state={state} />
            </>
          )}
        </WizardStep>
        <WizardStep
          id={SKILLS_STEP_ID}
          name={t("agentic.runWizard.stepSkills")}
          isDisabled={!canContinue || isStarting || isTableNext}
          footer={
            <NextStepFooter
              {...footer}
              canContinue={canContinue}
              waitsText={laterWaitsText}
            />
          }
        >
          <RunSkillsStep state={state} />
        </WizardStep>
        <WizardStep
          id={REVIEW_STEP_ID}
          name={t("terms.review")}
          // When a step leaves the list, Chromium keeps the old numbers (1, 3,
          // 4) until any CSS counter changes. This one counts nothing.
          // https://github.com/patternfly/patternfly/issues/7306
          navItem={{
            style: { counterReset: `steps-${hasApplicationsStep}-${isLocked}` },
          }}
          isDisabled={!canContinue || isTableNext}
          footer={
            <RunStepFooter
              {...footer}
              canRun={canContinue}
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
