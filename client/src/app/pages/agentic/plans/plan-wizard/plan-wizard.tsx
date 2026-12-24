import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  List,
  ListItem,
  Modal,
  Wizard,
  WizardHeader,
  WizardStep,
} from "@patternfly/react-core";

import { MigrationPlan } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  LoadErrorAlert,
  useLoadErrorRetry,
} from "@app/pages/agentic/components/load-error-alert";
import { useModalLayerEscape } from "@app/pages/agentic/components/modal-layer-escape";
import { TargetProfileLink } from "@app/pages/agentic/plans/components/target-profiles";
import { TargetProfilePlanWrite } from "@app/queries/agentic";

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

/** The agent menus of the stages are appended to this element. */
const MODAL_ID = "plan-wizard";

const SKILLS_STEP_ID = "step-skills";
const SAVE_ID = "plan-wizard-save";

/**
 * Each profile links to its row on the Target profiles page, where the user can
 * set its plan.
 */
const TargetProfilesFailedMessage: React.FC<{
  failures: TargetProfilePlanWrite[];
}> = ({ failures }) => {
  const { t } = useTranslation();
  return (
    <List isPlain>
      {failures.map(({ path: { archetype, targetProfile }, removes }) => (
        <ListItem key={targetProfile.id}>
          <Trans
            i18nKey={
              removes
                ? "agentic.plan.targetProfilesFailed.stillUses"
                : "agentic.plan.targetProfilesFailed.notAssigned"
            }
            t={t}
            components={{
              profile: (
                <TargetProfileLink
                  archetype={archetype}
                  targetProfile={targetProfile}
                />
              ),
            }}
          />
        </ListItem>
      ))}
    </List>
  );
};

/**
 * Nothing is read while the wizard is closed, and each opening starts from the
 * plan as it is then.
 */
export const PlanWizard: React.FC<PlanWizardProps> = ({
  isOpen,
  plan,
  onClose,
}) =>
  isOpen ? (
    <PlanWizardForm key={plan?.id ?? "new"} plan={plan} onClose={onClose} />
  ) : null;

const PlanWizardForm: React.FC<{
  plan: MigrationPlan | null;
  onClose: () => void;
}> = ({ plan, onClose }) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const isEdit = plan != null;
  const form = usePlanWizardForm({
    plan,
    onSaved: (failures) => {
      pushNotification({
        title: isEdit ? t("agentic.plan.updated") : t("agentic.plan.created"),
        variant: "success",
      });
      if (failures.length > 0) {
        pushNotification({
          title: t("agentic.plan.targetProfilesFailed.title", {
            count: failures.length,
          }),
          message: <TargetProfilesFailedMessage failures={failures} />,
          variant: "warning",
        });
      }
      onClose();
    },
  });
  const { agentsAndModels } = form;
  // The wizard closes itself after a successful save. Closing it earlier would
  // let that save close the next wizard that the user opens.
  const closeUnlessSaving = () => {
    if (!form.isSaving) onClose();
  };
  // Escape closes an open menu or popover, not the wizard with what was typed.
  const layerEscape = useModalLayerEscape({
    onClose,
    isBusy: form.isSaving,
    modalId: MODAL_ID,
  });
  const stepNames: Record<EditableStepId, string> = {
    [DETAILS_STEP_ID]: t("agentic.plan.detailsStep"),
    [STAGES_STEP_ID]: t("terms.stages"),
  };
  const title = isEdit
    ? t("agentic.plan.editPlan")
    : t("agentic.plan.createTitle");
  const appendToModal = () =>
    document.getElementById(MODAL_ID) ?? document.body;

  // When a retry loads the agents this alert goes away, so focus moves to the
  // first stage, or to Save on the Review step.
  const firstFormKey = form.stageFields[0]?.formKey;
  const focusAfterAgentsLoad = React.useCallback(
    () =>
      (
        document.getElementById(`stage-${firstFormKey}-toggle`) ??
        document.getElementById(SAVE_ID)
      )?.focus(),
    [firstFormKey]
  );
  const agentsRetry = useLoadErrorRetry(
    agentsAndModels.agentsFetchError,
    agentsAndModels.refetchAgents,
    focusAfterAgentsLoad
  );
  const agentsLoadError =
    agentsRetry != null ? (
      <LoadErrorAlert
        {...agentsRetry}
        isLiveRegion
        titleHeadingLevel="h3"
        title={t("agentic.plan.agentsLoadFailed")}
        retryFailedTitle={t("agentic.plan.agentsStillLoadFailed")}
      />
    ) : undefined;

  return (
    <Modal
      {...layerEscape}
      id={MODAL_ID}
      isOpen
      aria-label={title}
      variant="large"
    >
      <Wizard
        onClose={closeUnlessSaving}
        header={
          <WizardHeader
            onClose={closeUnlessSaving}
            closeButtonAriaLabel={t("agentic.plan.closeWizard")}
            title={title}
          />
        }
        isVisitRequired={plan == null}
      >
        <WizardStep
          id={DETAILS_STEP_ID}
          name={stepNames[DETAILS_STEP_ID]}
          // No other step opens while a save runs, because the save sends the
          // form as it was when the user pressed Save.
          isDisabled={form.isSaving}
          footer={{ isBackHidden: true, isNextDisabled: !form.isDetailsValid }}
        >
          <DetailsStep form={form} />
        </WizardStep>

        <WizardStep
          id={STAGES_STEP_ID}
          name={stepNames[STAGES_STEP_ID]}
          isDisabled={form.isSaving}
          footer={{ isNextDisabled: !form.isStagesValid }}
        >
          <StagesStep
            form={form}
            agentsLoadError={agentsLoadError}
            menuAppendTo={appendToModal}
          />
        </WizardStep>

        <WizardStep
          id={SKILLS_STEP_ID}
          name={t("agentic.plan.skillsStep")}
          isDisabled={form.isSaving}
        >
          <SkillsStep form={form} />
        </WizardStep>

        <WizardStep
          id="step-review"
          name={t("agentic.plan.reviewStep")}
          footer={{
            nextButtonText: isEdit ? t("actions.save") : t("actions.create"),
            isBackDisabled: form.isSaving,
            cancelButtonProps: { isDisabled: form.isSaving },
            isNextDisabled: !form.areOptionsLoaded,
            // The button stays focusable while the save runs, so that focus
            // stays in the wizard.
            nextButtonProps: {
              id: SAVE_ID,
              isAriaDisabled: form.isSaving,
              isLoading: form.isSaving || undefined,
            },
            onNext: form.submit,
          }}
        >
          <ReviewStep
            form={form}
            agentsLoadError={agentsLoadError}
            stepNames={stepNames}
          />
        </WizardStep>
      </Wizard>
    </Modal>
  );
};
