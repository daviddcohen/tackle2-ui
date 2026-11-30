import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Modal,
  Wizard,
  WizardHeader,
  WizardStep,
} from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { MigrationPlan } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { useModalReturnFocus } from "@app/pages/agentic/components/menu-return-focus";

import { DetailsStep } from "./details-step";
import { ReviewStep } from "./review-step";
import { SkillsStep } from "./skills-step";
import { StagesStep } from "./stages-step";
import {
  DETAILS_STEP_ID,
  EditableStepId,
  STAGES_STEP_ID,
  usePlanWizardForm,
} from "./use-plan-wizard-form";

interface PlanWizardProps {
  isOpen: boolean;
  plan: MigrationPlan | null;
  onClose: () => void;
}

/** The menus inside the wizard are appended here. */
const MODAL_ID = "plan-wizard";

const SKILLS_STEP_ID = "step-skills";

/**
 * The create toast's next step: a new plan is used by no target profile, and
 * plans are assigned on an archetype's target profiles page.
 */
const AssignPlanToastMessage: React.FC = () => {
  const { t } = useTranslation();
  const link = useLinkComponent(DevPaths.archetypes);
  return (
    <>
      {t("agentic.plan.createdAssignHint")}{" "}
      <Button variant="link" isInline component={link}>
        {t("agentic.execution.goToArchetypes")}
      </Button>
    </>
  );
};

/**
 * Create or edit a migration plan in four steps:
 * Plan details, Stages, Skills, Review (no Skills step on a server that
 * cannot resolve a plan's skills, `planSkillResolve`). Next
 * stays disabled until the step is valid, and every control that blocks it
 * says why (the Skills step never blocks it). Creating visits the steps in
 * order; editing can open any step. Nothing renders, and nothing is
 * fetched, while it is closed; each open starts from the plan as it is then.
 */
export const PlanWizard: React.FC<PlanWizardProps> = ({
  isOpen,
  plan,
  onClose,
}) => {
  // Here, not in the form: this stays mounted and sees the wizard close.
  useModalReturnFocus(isOpen);
  return isOpen ? (
    <PlanWizardForm key={plan?.id ?? "new"} plan={plan} onClose={onClose} />
  ) : null;
};

const PlanWizardForm: React.FC<{
  plan: MigrationPlan | null;
  onClose: () => void;
}> = ({ plan, onClose }) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const isEdit = plan != null;
  const form = usePlanWizardForm({
    plan,
    onSaved: () => {
      pushNotification({
        title: isEdit ? t("agentic.plan.updated") : t("agentic.plan.created"),
        // Plans are assigned on target profiles, where the server has them.
        message:
          !isEdit && capabilities.targetProfilePlans ? (
            <AssignPlanToastMessage />
          ) : undefined,
        variant: "success",
      });
      onClose();
    },
  });
  const { values, agentsAndModels } = form;
  const usedByCount = capabilities.targetProfilePlans
    ? (plan?.migrationPaths?.length ?? 0)
    : 0;

  const stepNames: Record<EditableStepId, string> = {
    [DETAILS_STEP_ID]: t("agentic.plan.detailsStep"),
    [STAGES_STEP_ID]: t("agentic.plan.stages"),
  };
  const title = isEdit
    ? t("agentic.plan.editPlan")
    : t("agentic.plan.createTitle");
  const appendToModal = () =>
    document.getElementById(MODAL_ID) ?? document.body;

  return (
    <Modal
      id={MODAL_ID}
      isOpen
      aria-label={title}
      // The agent menus claim Escape while open; anywhere else it closes.
      onEscapePress={onClose}
      variant="large"
    >
      <Wizard
        onClose={onClose}
        header={
          <WizardHeader
            onClose={onClose}
            closeButtonAriaLabel={t("agentic.plan.closeWizard")}
            title={title}
            description={t("agentic.plan.wizardDescription")}
          />
        }
        isVisitRequired={plan == null}
      >
        <WizardStep
          id={DETAILS_STEP_ID}
          name={stepNames[DETAILS_STEP_ID]}
          footer={{ isBackHidden: true, isNextDisabled: !form.isDetailsValid }}
        >
          <DetailsStep
            control={form.control}
            isEdit={isEdit}
            usedByCount={usedByCount}
            isLoadingPlans={form.plansQuery.isLoading}
            hasPlansLoadFailed={form.plansQuery.fetchError != null}
          />
        </WizardStep>

        <WizardStep
          id={STAGES_STEP_ID}
          name={stepNames[STAGES_STEP_ID]}
          footer={{ isNextDisabled: !form.isStagesValid }}
        >
          <StagesStep
            control={form.control}
            stageFields={form.stageFields}
            agents={agentsAndModels.agents}
            isLoadingAgents={agentsAndModels.isLoadingAgents}
            models={agentsAndModels.models}
            isStageExpanded={form.isStageExpanded}
            onToggleStage={form.toggleStage}
            onAddStage={form.addStage}
            onMoveStage={form.moveStage}
            onRemoveStage={form.removeStage}
            menuAppendTo={appendToModal}
          />
        </WizardStep>

        {capabilities.planSkillResolve && (
          <WizardStep id={SKILLS_STEP_ID} name={t("agentic.plan.skillsStep")}>
            <SkillsStep
              query={form.skillsQuery}
              stageTitles={form.stageTitles}
              hasTargetProfiles={usedByCount > 0}
              excludedIds={values.excludedSkillIds}
              onIncludeChange={form.setSkillIncluded}
              isEdit={isEdit}
            />
          </WizardStep>
        )}

        <WizardStep
          id="step-review"
          name={t("agentic.plan.reviewStep")}
          footer={{
            nextButtonText: isEdit ? t("actions.save") : t("actions.create"),
            isNextDisabled: form.isSaving || !form.areOptionsLoaded,
            onNext: form.submit,
          }}
        >
          <ReviewStep
            isEdit={isEdit}
            values={values}
            stageRows={form.stageFields.map((field, index) => ({
              key: field.formKey,
              name: values.stages[index]?.name ?? "",
              agentId: values.stages[index]?.agentId ?? null,
              instructions: values.stages[index]?.instructions ?? "",
              requiresApproval: values.stages[index]?.requiresApproval ?? false,
            }))}
            agents={agentsAndModels.agents}
            models={agentsAndModels.models}
            isLoadingAgentsOrModels={agentsAndModels.isLoading}
            skillsQuery={form.skillsQuery}
            stageTitles={form.stageTitles}
            savedExcluded={
              plan != null ? (plan.excludedSkills ?? []) : undefined
            }
            invalidStepId={form.invalidStepId}
            stepNames={stepNames}
            requestedStepId={form.requestedStepId}
            onStepShown={form.clearRequestedStep}
          />
        </WizardStep>
      </Wizard>
    </Modal>
  );
};
