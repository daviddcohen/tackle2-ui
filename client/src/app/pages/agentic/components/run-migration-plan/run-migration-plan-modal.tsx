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
import { RunOneApplicationPlan } from "./run-one-application-plan";
import { RunPlanStep } from "./run-plan-step";
import { RunReviewStep } from "./run-review-step";
import { RunAgainRun } from "./run-row-plans";
import { RunSkillsStep } from "./run-skills-step";
import {
  ApplicationsStepFooter,
  NextStepFooter,
  RunStepFooter,
} from "./run-step-footers";
import { rowsWithChoice } from "./run-target-profile-field";
import { useRunCandidates } from "./use-run-candidates";
import { useRunMigrationPlan } from "./use-run-migration-plan";
import { OnStartRuns } from "./use-start-migrations";

import "./run-migration-plan-modal.css";

const TITLE_ID = "run-migration-plan-title";
const PLAN_STEP_ID = "run-migration-plan-step-plan";
const PLAN_HELPER_ID = "run-migration-plan-plan-helper";
const BRANCH_FIELD_ID = "run-migration-plan-target-branch";
const SKILLS_STEP_ID = "run-migration-plan-step-skills";
const REVIEW_STEP_ID = "run-migration-plan-step-review";

/**
 * "Run migration plan". The first step has the migration plan and the target
 * branch:
 * - For several applications, the user picks one plan for all, or gives each
 *   its own in Applications, the next step.
 * - For one application, the user picks its plan.
 * - From a plan and on run again, the plans are given. The user ticks the
 *   applications to run in Applications, the next step.
 *
 * Skills has the skills of each plan, and its target profile where an
 * application reaches the plan by several. It shows only while something on it
 * can be changed. Review sums up what Run starts. When the Hub does not confirm
 * every run of a start, Applications shows in every case and says what happened.
 * Once a run started, the first step is gone.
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
  const isPlanGiven = plan != null || rerun != null;
  const onlyApplication =
    !isPlanGiven && applications?.length === 1 ? applications[0] : undefined;
  const hasPlanChoice = !isPlanGiven && onlyApplication == null;
  const candidates = useRunCandidates(applications, { isPlanGiven });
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
    hasPlanChoice,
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
    planChoice,
    isShown,
    isLocked,
    runningRows,
    withoutPlanRows,
    skills,
    rerunPlanNames,
    blockerText,
    branchError,
  } = state;
  // What the first step asks for, the choice for several applications aside.
  const arePlanAndBranchReady =
    isShown &&
    form.formState.isValid &&
    branchError == null &&
    blockerText == null;
  const canContinue = arePlanAndBranchReady && state.isRunnable;
  // What Next and Run wait for. Where the plan cannot run, no tick would help.
  const waitsText =
    blockerText ??
    (!isShown || !state.isNoneRunning
      ? undefined
      : planChoice?.isOnePlan
        ? t("agentic.runWizard.noneWillRun")
        : isPlanGiven
          ? t("agentic.runWizard.selectApplications")
          : t("agentic.runWizard.assignPlanToRun"));
  const branchState = form.getFieldState("targetBranch", form.formState);
  // The errors that keep the first step's Next unavailable, as they are shown.
  const errorIds = [
    blockerText != null && PLAN_HELPER_ID,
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
  const hasApplicationsStep =
    isPlanGiven || planChoice?.isOnePlan === false || state.hasNotStarted;
  const hasSkillsStep =
    !skills.isLocked &&
    (skills.canExclude || rowsWithChoice(runningRows).length > 0);
  // On the first step the answer can change: from there the step list must not
  // pass by the applications.
  const [isOnPlanStep, setOnPlanStep] = React.useState(true);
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
  const givenPlan = isPlanGiven && (
    <FormGroup label={t("agentic.entity.migrationPlan")} role="group">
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
            <HelperTextItem variant="error">{blockerText}</HelperTextItem>
          </HelperText>
        </FormHelperText>
      )}
    </FormGroup>
  );
  const targetBranchField = (
    <TargetBranchField
      control={form.control}
      name="targetBranch"
      fieldId={BRANCH_FIELD_ID}
      check={{ error: branchError }}
      // Its errors say when a branch cannot be used. Of several applications,
      // only the table marks those in a shared repository.
      description={
        onlyApplication != null && state.rows[0]?.sharesRepository
          ? t("agentic.runWizard.sharedRepositoryTooltip")
          : null
      }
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
        isVisitRequired={hasPlanChoice || withoutPlanRows.length > 0}
        header={
          <WizardHeader
            titleId={TITLE_ID}
            title={t("agentic.execution.startMigration")}
            description={
              hasPlanChoice
                ? t("agentic.runWizard.planApplications", {
                    count: applications?.length,
                  })
                : onlyApplication?.name
            }
            onClose={footer.onClose}
            closeButtonAriaLabel={t("actions.close")}
          />
        }
      >
        <WizardStep
          id={PLAN_STEP_ID}
          name={t("agentic.entity.migrationPlan")}
          isHidden={isLocked}
          isDisabled={isStarting}
          footer={
            <NextStepFooter
              {...footer}
              hasBack={false}
              canContinue={
                onlyApplication != null || planChoice?.isOnePlan
                  ? canContinue
                  : arePlanAndBranchReady && (isPlanGiven || planChoice != null)
              }
              errorIds={errorIds}
              waitsText={planChoice?.isOnePlan ? waitsText : undefined}
            />
          }
        >
          {loadingOrError ?? (
            <>
              {targetProfilesAlert}
              {hasPlanChoice ? (
                <RunPlanStep state={state}>{targetBranchField}</RunPlanStep>
              ) : (
                <Grid>
                  <GridItem lg={8}>
                    {/* Only Next moves on: Enter in the target branch must not. */}
                    <Form onSubmit={(event) => event.preventDefault()}>
                      {givenPlan || <RunOneApplicationPlan state={state} />}
                      {targetBranchField}
                    </Form>
                  </GridItem>
                </Grid>
              )}
            </>
          )}
        </WizardStep>
        <WizardStep
          id={APPLICATIONS_STEP_ID}
          name={t("terms.applications")}
          body={{ className: "run-applications-step" }}
          isHidden={!hasApplicationsStep}
          // Once a run started, Back must find this step: it is the first.
          isDisabled={isStarting || (!isLocked && !arePlanAndBranchReady)}
          footer={
            <ApplicationsStepFooter
              {...footer}
              hasBack={!isLocked}
              canContinue={canContinue}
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
              {isLocked && (
                // A run started: the first step's answers stay.
                <Form className={spacing.mbMd}>
                  <Grid hasGutter>
                    {givenPlan && <GridItem lg={4}>{givenPlan}</GridItem>}
                    <GridItem lg={8}>
                      <FormGroup
                        label={t("agentic.execution.targetBranch")}
                        role="group"
                      >
                        <Content component="p">{state.targetBranch}</Content>
                      </FormGroup>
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
          isHidden={!hasSkillsStep}
          isDisabled={!canContinue || isStarting || isTableNext}
          footer={
            <NextStepFooter
              {...footer}
              canContinue={canContinue}
              waitsText={waitsText}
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
          // Closed as fixed in Chrome 132; still seen in Chromium 141, 156 and
          // 159.
          navItem={{
            style: {
              counterReset: `steps-${hasApplicationsStep}-${hasSkillsStep}-${isLocked}`,
            },
          }}
          isDisabled={!canContinue || isTableNext}
          footer={
            <RunStepFooter
              {...footer}
              canRun={canContinue}
              waitsText={waitsText}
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
