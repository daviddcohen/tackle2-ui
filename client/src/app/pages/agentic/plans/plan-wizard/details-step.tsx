import * as React from "react";
import { Control } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Form,
  FormHelperText,
  HelperText,
  HelperTextItem,
  TextInput,
} from "@patternfly/react-core";

import { capabilities } from "@app/agentic/capabilities";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
} from "@app/components/HookFormPFFields";
import { getValidatedFromErrors } from "@app/utils/utils";

import { PlanFormValues } from "./plan-form";

export interface DetailsStepProps {
  control: Control<PlanFormValues>;
  isEdit: boolean;
  /** Target profiles that use the plan: an edit applies to each of them. */
  usedByCount: number;
  /** The plans a new name is checked against are loading. */
  isLoadingPlans: boolean;
  /** They could not be loaded: the name cannot be checked. */
  hasPlansLoadFailed: boolean;
}

/**
 * The Plan details step: Name and Description. A new plan's name is checked
 * against the other plans once they load; an edit keeps its name. The Name
 * helper says, in this order, that the plans could not be loaded, that they
 * are loading, or what is wrong with the name.
 */
export const DetailsStep: React.FC<DetailsStepProps> = ({
  control,
  isEdit,
  usedByCount,
  isLoadingPlans,
  hasPlansLoadFailed,
}) => {
  const { t } = useTranslation();
  const plansHelper = hasPlansLoadFailed ? (
    <HelperTextItem variant="error">
      {t("agentic.plan.plansLoadFailed")}
    </HelperTextItem>
  ) : isLoadingPlans ? (
    <HelperTextItem>{t("agentic.plan.loadingPlans")}</HelperTextItem>
  ) : null;
  return (
    <Form onSubmit={(event) => event.preventDefault()}>
      {/* As Models: an edit applies to every target profile that uses the plan. */}
      {capabilities.targetProfilePlans && usedByCount > 0 && (
        <Alert
          isInline
          isPlain
          variant="warning"
          component="h3"
          title={t("agentic.plan.usedByTargetProfiles", {
            count: usedByCount,
          })}
        />
      )}
      <HookFormPFGroupController
        control={control}
        name="name"
        label={t("terms.name")}
        fieldId="plan-name"
        isRequired
        helperText={isEdit ? t("agentic.common.nameReadOnly") : undefined}
        // The plans' state comes first: without them the name is unchecked.
        errorsSuppressed={plansHelper != null}
        renderInput={({
          field: { onChange, onBlur, value, name, ref },
          fieldState: { isDirty, isTouched, error },
        }) => (
          <>
            <TextInput
              ref={ref}
              name={name}
              id="plan-name"
              aria-describedby={
                plansHelper != null
                  ? "plan-name-plans-helper"
                  : isEdit || (error?.message && (isDirty || isTouched))
                    ? "plan-name-helper"
                    : undefined
              }
              isRequired
              isDisabled={isEdit}
              value={value}
              onChange={(_event, text) => onChange(text)}
              onBlur={onBlur}
              validated={
                plansHelper != null
                  ? "default"
                  : getValidatedFromErrors(error, isDirty, isTouched)
              }
            />
            {plansHelper != null && (
              <FormHelperText id="plan-name-plans-helper">
                <HelperText>{plansHelper}</HelperText>
              </FormHelperText>
            )}
          </>
        )}
      />
      {capabilities.entityDescriptions && (
        <HookFormPFTextArea
          control={control}
          name="description"
          label={t("terms.description")}
          fieldId="plan-description"
          helperText={t("agentic.plan.descriptionHelper")}
          rows={3}
          resizeOrientation="vertical"
        />
      )}
    </Form>
  );
};
