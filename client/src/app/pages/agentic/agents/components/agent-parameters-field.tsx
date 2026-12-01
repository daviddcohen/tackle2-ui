import * as React from "react";
import { TFunction } from "i18next";
import { Control, useFieldArray, useFormState } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { array, mixed, object, string } from "yup";
import {
  Button,
  ButtonVariant,
  FormFieldGroupHeader,
  FormHelperText,
  FormSelect,
  FormSelectOption,
  Grid,
  GridItem,
  HelperText,
  HelperTextItem,
} from "@patternfly/react-core";
import { MinusCircleIcon } from "@patternfly/react-icons";

import { AgentParameter } from "@app/agentic";
import { ControlledFormFieldGroupExpandable } from "@app/components/ControlledFormFieldGroupExpandable";
import {
  HookFormPFGroupController,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";

import type { AgentFormValues } from "./agent-form";
import "./agent-parameters-field.css";

type ParameterType = AgentParameter["type"];
const PARAMETER_TYPES: ParameterType[] = ["string", "number", "boolean"];

/** One parameter row as the form holds it: an empty default is none. */
export interface ParameterFormValue {
  name: string;
  type: ParameterType;
  description: string;
  defaultValue: string;
}

/** A default value must parse as the parameter's declared type (empty means no default). */
export const isValidParameterDefault = (
  type: ParameterType,
  value: string
): boolean => {
  const trimmed = value.trim();
  if (trimmed === "") return true;
  if (type === "number") return Number.isFinite(Number(trimmed));
  if (type === "boolean") return trimmed === "true" || trimmed === "false";
  return true;
};

/** Index of the first parameter whose name repeats an earlier one (case-insensitive), or -1. */
export const findDuplicateParameterIndex = (
  parameters: { name?: string }[]
): number => {
  const seen = new Set<string>();
  return parameters.findIndex(({ name }) => {
    const key = (name ?? "").trim().toLowerCase();
    if (key === "") return false;
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
};

/**
 * A parameter name the controller accepts (the Agent CRD's pattern). The
 * prompt names a parameter as `$(agent.<name>)`.
 */
export const PARAMETER_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const AGENT_PARAMETER_REFERENCE = /\$\(agent\.([a-zA-Z_][a-zA-Z0-9_]*)\)/g;

/**
 * The names `prompt` references as `$(agent.<name>)` that no parameter
 * declares, each once, in order. The controller fails every run of an Agent
 * with one ("unresolved parameter references"); names match exactly.
 * `$(workflow.<name>)` comes from a migration plan, so it is not checked.
 */
export const findUndeclaredPromptReferences = (
  prompt: string,
  parameterNames: string[]
): string[] => {
  const declared = new Set(parameterNames.map((name) => name.trim()));
  const undeclared = new Set<string>();
  for (const [, name] of prompt.matchAll(AGENT_PARAMETER_REFERENCE)) {
    if (!declared.has(name)) undeclared.add(name);
  }
  return [...undeclared];
};

export const toParameterFormValues = (
  parameters: AgentParameter[]
): ParameterFormValue[] =>
  parameters.map((parameter) => ({
    ...parameter,
    defaultValue: parameter.defaultValue || "",
  }));

export const toAgentParameters = (
  values: ParameterFormValue[]
): AgentParameter[] =>
  values.map((parameter) => ({
    ...parameter,
    name: parameter.name.trim(),
    description: parameter.description.trim(),
    defaultValue: parameter.defaultValue.trim() || undefined,
  }));

/**
 * The rules of the parameter rows: named as the controller accepts, unique
 * names, typed defaults.
 */
export const parametersSchema = (t: TFunction) =>
  array()
    .of(
      object({
        name: string()
          .trim()
          .required(t("agentic.agent.validation.parameterNameRequired"))
          .matches(
            PARAMETER_NAME_PATTERN,
            t("agentic.agent.validation.parameterNamePattern")
          ),
        type: mixed<ParameterType>().oneOf(PARAMETER_TYPES).required(),
        description: string().defined(),
        defaultValue: string()
          .defined()
          .test(
            "typed-default",
            t("agentic.agent.validation.parameterDefaultType"),
            function (value) {
              const type: ParameterType = this.parent?.type ?? "string";
              return isValidParameterDefault(type, value ?? "");
            }
          ),
      })
    )
    .defined()
    .test(
      "unique-parameter-names",
      t("agentic.agent.validation.parameterNameDuplicate"),
      function (parameters) {
        const index = findDuplicateParameterIndex(parameters ?? []);
        return index === -1
          ? true
          : this.createError({
              path: `${this.path}[${index}].name`,
              message: t("agentic.agent.validation.parameterNameDuplicate"),
            });
      }
    );

export interface AgentParametersFieldProps {
  control: Control<AgentFormValues>;
  /** Open on first render; adding a parameter opens it too. */
  isInitiallyExpanded: boolean;
}

/**
 * The agent form's Parameters group: one row per parameter. A save the Hub
 * refused for the parameters shows its explanation at the top of the group,
 * and opens it.
 */
export const AgentParametersField: React.FC<AgentParametersFieldProps> = ({
  control,
  isInitiallyExpanded,
}) => {
  const { t } = useTranslation();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "parameters",
  });
  const [isExpanded, setIsExpanded] = React.useState(isInitiallyExpanded);
  const { errors } = useFormState({ control, name: "parameters" });
  const saveError =
    errors.parameters?.type === "server"
      ? errors.parameters.message
      : undefined;
  React.useEffect(() => {
    if (saveError != null) setIsExpanded(true);
  }, [saveError]);

  return (
    <ControlledFormFieldGroupExpandable
      isExpanded={isExpanded}
      onToggle={() => setIsExpanded((expanded) => !expanded)}
      toggleAriaLabel={t("agentic.agent.parameters")}
      header={
        <FormFieldGroupHeader
          titleText={{
            text: t("agentic.agent.parameters"),
            id: "agent-parameters",
          }}
          titleDescription={t("agentic.agent.parametersHelp")}
          actions={
            <Button
              type="button"
              variant={ButtonVariant.secondary}
              onClick={() => {
                append({
                  name: "",
                  type: "string",
                  description: "",
                  defaultValue: "",
                });
                setIsExpanded(true);
              }}
            >
              {t("agentic.agent.addParameter")}
            </Button>
          }
        />
      }
    >
      {saveError != null && (
        <FormHelperText>
          <HelperText isLiveRegion>
            <HelperTextItem variant="error">{saveError}</HelperTextItem>
          </HelperText>
        </FormHelperText>
      )}
      {fields.map((field, index) => (
        <Grid hasGutter key={field.id}>
          <GridItem span={3}>
            <HookFormPFTextInput
              control={control}
              name={`parameters.${index}.name`}
              label={t("agentic.agent.parameterName")}
              fieldId={`agent-parameter-${index}-name`}
              isRequired
            />
          </GridItem>
          <GridItem span={2}>
            <HookFormPFGroupController
              control={control}
              name={`parameters.${index}.type`}
              label={t("agentic.agent.parameterType")}
              fieldId={`agent-parameter-${index}-type`}
              renderInput={({ field: { value, onChange } }) => (
                <FormSelect
                  id={`agent-parameter-${index}-type`}
                  value={value}
                  onChange={(_event, nextValue) => onChange(nextValue)}
                >
                  {PARAMETER_TYPES.map((type) => (
                    <FormSelectOption
                      key={type}
                      value={type}
                      label={t(`agentic.agent.parameterTypes.${type}`)}
                    />
                  ))}
                </FormSelect>
              )}
            />
          </GridItem>
          <GridItem span={3}>
            <HookFormPFTextInput
              control={control}
              name={`parameters.${index}.defaultValue`}
              label={t("agentic.agent.parameterDefault")}
              fieldId={`agent-parameter-${index}-default`}
            />
          </GridItem>
          <GridItem span={3}>
            <HookFormPFTextInput
              control={control}
              name={`parameters.${index}.description`}
              label={t("terms.description")}
              fieldId={`agent-parameter-${index}-description`}
            />
          </GridItem>
          <GridItem span={1} className="agent-parameter-remove">
            <Button
              type="button"
              variant={ButtonVariant.plain}
              icon={<MinusCircleIcon />}
              aria-label={t("agentic.agent.removeParameter")}
              onClick={() => remove(index)}
            />
          </GridItem>
        </Grid>
      ))}
    </ControlledFormFieldGroupExpandable>
  );
};
