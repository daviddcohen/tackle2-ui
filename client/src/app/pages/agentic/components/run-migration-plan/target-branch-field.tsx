import * as React from "react";
import { Control, FieldPathByValue, FieldValues } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  FormHelperText,
  HelperText,
  HelperTextItem,
  TextInput,
} from "@patternfly/react-core";

import { HookFormPFGroupController } from "@app/components/HookFormPFFields";

import { TargetBranchCheck } from "./target-branch";

interface TargetBranchFieldProps<TFieldValues extends FieldValues> {
  control: Control<TFieldValues>;
  /** The form's target branch field: a string with the form's required rule. */
  name: FieldPathByValue<TFieldValues, string>;
  fieldId: string;
  /** The branch check of the applications that run (`useTargetBranchCheck`). */
  check?: TargetBranchCheck;
}

/**
 * The target branch the agents push to, with the form's required rule and
 * the branch check of the applications that run, as one field error. Built
 * from its parts rather than `HookFormPFTextInput`: that one shows only the
 * form's own error, and this one also shows the branch check's error, or
 * says the source branches could not be checked. The Run migration plan
 * dialog and the Test agent dialog share it.
 */
export const TargetBranchField = <TFieldValues extends FieldValues>({
  control,
  name,
  fieldId,
  check,
}: TargetBranchFieldProps<TFieldValues>) => {
  const { t } = useTranslation();
  return (
    <HookFormPFGroupController
      control={control}
      name={name}
      label={t("agentic.execution.targetBranch")}
      fieldId={fieldId}
      isRequired
      errorsSuppressed
      renderInput={({
        field: { onChange, onBlur, value, name: inputName, ref },
        fieldState: { error, isDirty, isTouched },
      }) => {
        const message =
          (isDirty || isTouched ? error?.message : undefined) ?? check?.error;
        const helper =
          message != null
            ? { variant: "error" as const, text: message }
            : check?.isUnchecked
              ? {
                  variant: "warning" as const,
                  text: t("agentic.execution.targetBranchUnchecked"),
                }
              : {
                  variant: "default" as const,
                  text: t("agentic.execution.targetBranchDescription"),
                };
        return (
          <>
            <TextInput
              ref={ref}
              name={inputName}
              id={fieldId}
              aria-describedby={`${fieldId}-helper`}
              isRequired
              value={value}
              onChange={(_event, text) => onChange(text)}
              onBlur={onBlur}
              validated={message != null ? "error" : "default"}
            />
            <FormHelperText id={`${fieldId}-helper`}>
              <HelperText>
                <HelperTextItem variant={helper.variant}>
                  {helper.text}
                </HelperTextItem>
              </HelperText>
            </FormHelperText>
          </>
        );
      }}
    />
  );
};
