import * as React from "react";
import { useTranslation } from "react-i18next";
import { Form, TextInput } from "@patternfly/react-core";

import { capabilities } from "@app/agentic/capabilities";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
} from "@app/components/HookFormPFFields";
import { getValidatedFromErrors } from "@app/utils/utils";

import {
  LoadErrorAlert,
  useLoadErrorRetry,
} from "../../components/load-error-alert";

import { TargetProfilesField } from "./target-profiles-field";
import type { PlanWizardForm } from "./use-plan-wizard-form";

const PLANS_ERROR_ID = "plan-name-plans-error";

export const DetailsStep: React.FC<{ form: PlanWizardForm }> = ({ form }) => {
  const { t } = useTranslation();
  const { control, isNameReadOnly, plansQuery } = form;
  const nameInputRef = React.useRef<HTMLInputElement | null>(null);
  const focusName = React.useCallback(() => nameInputRef.current?.focus(), []);
  // A read-only name is not checked against the other plans, so a failed read
  // of them does not matter.
  const plansError = isNameReadOnly ? undefined : form.plansFetchError;
  const plansRetry = useLoadErrorRetry(
    plansError,
    plansQuery.refetch,
    focusName
  );
  const hasPlansLoadFailed = plansError != null;
  const isNameUnchecked = hasPlansLoadFailed || plansQuery.isLoading;
  return (
    <Form onSubmit={(event) => event.preventDefault()}>
      {plansRetry != null && (
        <LoadErrorAlert
          {...plansRetry}
          isLiveRegion
          titleHeadingLevel="h3"
          title={t("agentic.plan.plansLoadFailed")}
          retryFailedTitle={t("agentic.plan.plansStillLoadFailed")}
          titleId={PLANS_ERROR_ID}
        />
      )}
      <HookFormPFGroupController
        control={control}
        name="name"
        label={t("terms.name")}
        fieldId="plan-name"
        isRequired={!isNameReadOnly}
        helperText={
          isNameReadOnly ? t("agentic.common.nameReadOnly") : undefined
        }
        errorsSuppressed={isNameUnchecked}
        renderInput={({
          field: { onChange, onBlur, value, name, ref },
          fieldState: { isDirty, isTouched, error },
        }) => (
          <TextInput
            ref={(element) => {
              ref(element);
              nameInputRef.current = element;
            }}
            name={name}
            id="plan-name"
            aria-describedby={
              hasPlansLoadFailed
                ? PLANS_ERROR_ID
                : isNameReadOnly ||
                    (!plansQuery.isLoading &&
                      error?.message &&
                      (isDirty || isTouched))
                  ? "plan-name-helper"
                  : undefined
            }
            isRequired={!isNameReadOnly}
            readOnlyVariant={isNameReadOnly ? "default" : undefined}
            value={value}
            onChange={(_event, text) => onChange(text)}
            onBlur={onBlur}
            validated={
              isNameUnchecked
                ? "default"
                : getValidatedFromErrors(error, isDirty, isTouched)
            }
          />
        )}
      />
      {capabilities.entityDescriptions && (
        <HookFormPFTextArea
          control={control}
          name="description"
          label={t("terms.description")}
          fieldId="plan-description"
          rows={3}
          resizeOrientation="vertical"
        />
      )}
      {form.canAssignTargetProfiles && (
        <TargetProfilesField control={control} {...form.targetProfiles} />
      )}
    </Form>
  );
};
