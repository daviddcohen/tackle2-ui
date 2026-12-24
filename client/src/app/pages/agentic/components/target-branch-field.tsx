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
  name: FieldPathByValue<TFieldValues, string>;
  fieldId: string;
  check?: Pick<TargetBranchCheck, "error">;
  /** Null shows no helper text. */
  description?: string | null;
}

/**
 * `HookFormPFTextInput` shows only the form's own error. This field also shows
 * the branch check's error.
 */
export const TargetBranchField = <TFieldValues extends FieldValues>({
  control,
  name,
  fieldId,
  check,
  description,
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
            : description === null
              ? undefined
              : {
                  variant: "default" as const,
                  text:
                    description ??
                    t("agentic.execution.targetBranchDescription"),
                };
        return (
          <>
            <TextInput
              ref={ref}
              name={inputName}
              id={fieldId}
              aria-describedby={
                helper != null ? `${fieldId}-helper` : undefined
              }
              isRequired
              value={value}
              onChange={(_event, text) => onChange(text)}
              onBlur={onBlur}
              validated={message != null ? "error" : "default"}
            />
            {helper != null && (
              <FormHelperText id={`${fieldId}-helper`}>
                <HelperText isLiveRegion={message != null}>
                  <HelperTextItem variant={helper.variant}>
                    {helper.text}
                  </HelperTextItem>
                </HelperText>
              </FormHelperText>
            )}
          </>
        );
      }}
    />
  );
};
