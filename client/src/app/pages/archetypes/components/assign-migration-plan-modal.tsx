import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as yup from "yup";
import {
  Alert,
  AlertActionLink,
  Form,
  FormSelect,
  FormSelectOption,
  Modal,
  ModalBody,
  ModalHeader,
} from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import type { MigrationPlan } from "@app/agentic";
import type { Archetype, TargetProfile } from "@app/api/models";
import { HookFormPFGroupController } from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { useAssignPlanToTargetProfileMutation } from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

import {
  TargetProfileModalFooter,
  TargetProfileModalNotice,
} from "./target-profile-modal-parts";

const FORM_ID = "assign-migration-plan-form";
const TITLE_ID = "assign-migration-plan-modal-title";
const DESCRIPTION_ID = "assign-migration-plan-modal-description";
const SELECT_ID = "migration-plan-select";

export interface AssignMigrationPlanModalProps {
  archetype: Archetype;
  profile: TargetProfile;
  /** The plan assigned to the profile today, if any. */
  assignedPlan: MigrationPlan | undefined;
  /** Every migration plan: any plan can be assigned to any target profile. */
  plans: MigrationPlan[];
  isPlansError: boolean;
  linkTo: (pathname: string) => LinkTarget;
  onClose: () => void;
}

/**
 * Assign (or change) the migration plan of a target profile.
 * When nothing can be submitted, the field is replaced by an alert with the
 * next step and the footer is a single secondary Close, as in the other
 * target profile modals.
 */
export const AssignMigrationPlanModal: React.FC<
  AssignMigrationPlanModalProps
> = ({
  archetype,
  profile,
  assignedPlan,
  plans,
  isPlansError,
  linkTo,
  onClose,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const PlansLink = useLinkComponent(linkTo(DevPaths.migrationPlans));
  const { mutate: assignPlan, isPending } =
    useAssignPlanToTargetProfileMutation(
      () => {
        pushNotification({
          title: t("agentic.archetype.planAssigned", {
            profile: profile.name,
          }),
          variant: "success",
        });
        onClose();
      },
      (error: AxiosError) =>
        pushNotification({
          title: getAxiosErrorMessage(error),
          variant: "danger",
        })
    );

  const hasForm = !isPlansError && plans.length > 0;
  let content: React.ReactNode;
  if (hasForm) {
    content = (
      <AssignMigrationPlanForm
        plans={plans}
        assignedPlanId={assignedPlan?.id}
        isSaving={isPending}
        onSave={(planId) =>
          assignPlan({
            archetypeId: archetype.id,
            targetProfileId: profile.id,
            planId,
          })
        }
        onCancel={onClose}
      />
    );
  } else if (isPlansError) {
    content = (
      <TargetProfileModalNotice
        onClose={onClose}
        alert={
          <Alert
            component="h2"
            variant="danger"
            isInline
            isPlain
            title={t("agentic.archetype.plansLoadFailed")}
          />
        }
      />
    );
  } else {
    content = (
      <TargetProfileModalNotice
        onClose={onClose}
        alert={
          <Alert
            component="h2"
            variant="info"
            isInline
            title={t("agentic.archetype.noPlansTitle")}
            actionLinks={
              <AlertActionLink component={PlansLink}>
                {t("agentic.archetype.goToPlans")}
              </AlertActionLink>
            }
          >
            {t("agentic.archetype.noPlansBody", { profile: profile.name })}
          </Alert>
        }
      />
    );
  }

  return (
    <Modal
      variant="small"
      isOpen
      onClose={() => {
        if (!isPending) onClose();
      }}
      aria-labelledby={TITLE_ID}
      aria-describedby={DESCRIPTION_ID}
      id="assign-migration-plan-modal"
      // Other states keep the default: their first tabbable element.
      elementToFocus={hasForm ? `#${SELECT_ID}` : undefined}
    >
      <ModalHeader
        labelId={TITLE_ID}
        descriptorId={DESCRIPTION_ID}
        title={
          assignedPlan
            ? t("agentic.archetype.changePlan")
            : t("agentic.archetype.assignPlan")
        }
        description={t("agentic.archetype.assignPlanDescription", {
          archetype: archetype.name,
          profile: profile.name,
        })}
      />
      {content}
    </Modal>
  );
};

interface AssignMigrationPlanFormValues {
  /** Empty until a plan is chosen. */
  planId: string;
}

const assignMigrationPlanSchema = yup.object({
  planId: yup.string().required(),
});

const AssignMigrationPlanForm: React.FC<{
  plans: MigrationPlan[];
  assignedPlanId: string | undefined;
  isSaving: boolean;
  onSave: (planId: string) => void;
  onCancel: () => void;
}> = ({ plans, assignedPlanId, isSaving, onSave, onCancel }) => {
  const { t } = useTranslation();
  const {
    control,
    handleSubmit,
    formState: { isValid, isDirty },
  } = useForm<AssignMigrationPlanFormValues>({
    defaultValues: { planId: assignedPlanId ?? "" },
    resolver: yupResolver(assignMigrationPlanSchema),
    mode: "all",
  });
  // Dirty means a plan other than the assigned one is chosen.
  const canSubmit = isValid && isDirty;

  return (
    <>
      <ModalBody>
        <Form
          id={FORM_ID}
          onSubmit={handleSubmit((values) => {
            if (canSubmit && !isSaving) onSave(values.planId);
          })}
        >
          <HookFormPFGroupController
            control={control}
            name="planId"
            label={t("agentic.entity.migrationPlan")}
            fieldId={SELECT_ID}
            isRequired
            helperText={t("agentic.archetype.assignPlanHelper")}
            renderInput={({ field: { value, onChange, onBlur } }) => (
              <FormSelect
                id={SELECT_ID}
                value={value}
                onChange={(_event, next) => onChange(next)}
                onBlur={onBlur}
                aria-describedby={`${SELECT_ID}-helper`}
              >
                <FormSelectOption
                  value=""
                  label={t("agentic.archetype.selectPlan")}
                  isDisabled
                />
                {plans.map((plan) => (
                  <FormSelectOption
                    key={plan.id}
                    value={plan.id}
                    label={plan.name}
                  />
                ))}
              </FormSelect>
            )}
          />
        </Form>
      </ModalBody>
      <TargetProfileModalFooter
        formId={FORM_ID}
        canSubmit={canSubmit}
        isSaving={isSaving}
        onCancel={onCancel}
      />
    </>
  );
};
