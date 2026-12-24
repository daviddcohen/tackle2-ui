import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as yup from "yup";
import {
  AlertActionLink,
  Form,
  FormSelect,
  FormSelectOption,
  ModalBody,
} from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import type { MigrationPlan } from "@app/agentic";
import type { Archetype, TargetProfile } from "@app/api/models";
import { HookFormPFGroupController } from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { FormModalFooter } from "@app/components/form-modal-footer";
import { OptionsModal } from "@app/components/options-modal";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import {
  useAssignPlanToTargetProfileMutation,
  useUnassignPlanFromTargetProfileMutation,
} from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

const FORM_ID = "assign-migration-plan-form";
const SELECT_ID = "migration-plan-select";

export interface AssignMigrationPlanModalProps {
  archetype: Archetype;
  profile: TargetProfile;
  assignedPlan: MigrationPlan | undefined;
  plans: MigrationPlan[];
  isPlansError: boolean;
  onClose: () => void;
}

export const AssignMigrationPlanModal: React.FC<
  AssignMigrationPlanModalProps
> = ({ archetype, profile, assignedPlan, plans, isPlansError, onClose }) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const PlansLink = useLinkComponent(DevPaths.migrationPlans);
  const onSaved = () => {
    pushNotification({
      title: t("agentic.archetype.planAssigned", { profile: profile.name }),
      variant: "success",
    });
    onClose();
  };
  const onFailed = (error: AxiosError) =>
    pushNotification({
      title: getAxiosErrorMessage(error),
      variant: "danger",
    });
  const assign = useAssignPlanToTargetProfileMutation(onSaved, onFailed);
  const unassign = useUnassignPlanFromTargetProfileMutation(onSaved, onFailed);
  const isPending = assign.isPending || unassign.isPending;

  return (
    <OptionsModal
      id="assign-migration-plan-modal"
      title={
        assignedPlan
          ? t("agentic.archetype.changePlanFor", { profile: profile.name })
          : t("agentic.archetype.assignPlanFor", { profile: profile.name })
      }
      elementToFocus={`#${SELECT_ID}`}
      isSaving={isPending}
      isError={isPlansError}
      errorTitle={t("agentic.plan.plansLoadFailed")}
      emptyTitle={t("agentic.archetype.noPlansTitle")}
      emptyAction={
        <AlertActionLink component={PlansLink}>
          {t("agentic.archetype.goToPlans")}
        </AlertActionLink>
      }
      onClose={onClose}
    >
      {plans.length > 0 && (
        <AssignMigrationPlanForm
          plans={plans}
          assignedPlan={assignedPlan}
          isSaving={isPending}
          onSave={(planId, startPlan) => {
            const ids = {
              archetypeId: archetype.id,
              targetProfileId: profile.id,
            };
            if (planId !== NO_PLAN) assign.mutate({ ...ids, planId });
            else if (startPlan != null) {
              unassign.mutate({ ...ids, planId: startPlan.id });
            }
          }}
          onCancel={onClose}
        />
      )}
    </OptionsModal>
  );
};

interface AssignMigrationPlanFormValues {
  planId: string;
}

/** The value of "no migration plan", and of the placeholder. */
const NO_PLAN = "";

const AssignMigrationPlanForm: React.FC<{
  plans: MigrationPlan[];
  assignedPlan: MigrationPlan | undefined;
  isSaving: boolean;
  /** `startPlan` is the plan that was assigned when the form opened. */
  onSave: (planId: string, startPlan: MigrationPlan | undefined) => void;
  onCancel: () => void;
}> = ({ plans, assignedPlan, isSaving, onSave, onCancel }) => {
  const { t } = useTranslation();
  // Clearing removes this plan, not one that somebody else assigned since.
  const [startPlan] = React.useState(assignedPlan);
  // No plan is a valid choice only when there is a plan to clear.
  const schema = React.useMemo(
    () =>
      yup.object({
        planId:
          assignedPlan != null
            ? yup.string().defined()
            : yup.string().required(t("validation.required")),
      }),
    [assignedPlan, t]
  );
  const {
    control,
    handleSubmit,
    formState: { isValid, isDirty },
  } = useForm<AssignMigrationPlanFormValues>({
    defaultValues: { planId: assignedPlan?.id ?? NO_PLAN },
    resolver: yupResolver(schema),
    mode: "all",
  });
  const canSubmit = isValid && isDirty;

  return (
    <>
      <ModalBody>
        <Form
          id={FORM_ID}
          onSubmit={handleSubmit((values) => {
            if (canSubmit && !isSaving) onSave(values.planId, startPlan);
          })}
        >
          <HookFormPFGroupController
            control={control}
            name="planId"
            label={t("agentic.entity.migrationPlan")}
            fieldId={SELECT_ID}
            isRequired={assignedPlan == null}
            renderInput={({ field: { value, onChange, onBlur } }) => (
              <FormSelect
                id={SELECT_ID}
                value={value}
                onChange={(_event, next) => onChange(next)}
                onBlur={onBlur}
              >
                <FormSelectOption
                  value={NO_PLAN}
                  label={
                    assignedPlan != null
                      ? t("agentic.archetype.noPlanOption")
                      : t("agentic.archetype.selectPlan")
                  }
                  isDisabled={assignedPlan == null}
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
      <FormModalFooter
        formId={FORM_ID}
        canSubmit={canSubmit}
        isSaving={isSaving}
        onCancel={onCancel}
      />
    </>
  );
};
