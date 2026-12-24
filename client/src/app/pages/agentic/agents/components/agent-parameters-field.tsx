import * as React from "react";
import { TFunction } from "i18next";
import {
  Control,
  useFieldArray,
  useFormState,
  useWatch,
} from "react-hook-form";
import { useTranslation } from "react-i18next";
import { array, mixed, object, string } from "yup";
import {
  Button,
  ButtonVariant,
  Checkbox,
  FormFieldGroup,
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

type ParameterType = AgentParameter["type"];
const PARAMETER_TYPES: ParameterType[] = ["string", "number", "boolean"];

export interface ParameterFormValue {
  name: string;
  type: ParameterType;
  description: string;
  /**
   * Not shown or saved while `required` is set: the Agent CRD refuses a
   * required parameter that has a default.
   */
  defaultValue: string;
  required?: boolean;
}

/** A decimal number. The controller also refuses `0x10`. */
const DECIMAL_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** A boolean as the controller parses it (Go's `ParseBool`). */
const BOOLEAN = /^(1|t|T|TRUE|true|True|0|f|F|FALSE|false|False)$/;

const isValidParameterDefault = (
  type: ParameterType,
  value: string
): boolean => {
  const trimmed = value.trim();
  if (trimmed === "") return true;
  if (type === "number") {
    return DECIMAL_NUMBER.test(trimmed) && Number.isFinite(Number(trimmed));
  }
  if (type === "boolean") return BOOLEAN.test(trimmed);
  return true;
};

/**
 * Ignores case, except between two of `savedNames`: the controller tells
 * `Foo` from `foo`, so an agent made outside the UI may have both.
 */
const findDuplicateParameterIndex = (
  parameters: { name?: string }[],
  savedNames: string[] = []
): number => {
  const names = parameters.map(({ name }) => (name ?? "").trim());
  return names.findIndex(
    (name, index) =>
      name !== "" &&
      names
        .slice(0, index)
        .some(
          (earlier) =>
            earlier === name ||
            (earlier.toLowerCase() === name.toLowerCase() &&
              !(savedNames.includes(earlier) && savedNames.includes(name)))
        )
  );
};

/** The Agent CRD's pattern. */
const PARAMETER_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const AGENT_PARAMETER_REFERENCE = /\$\(agent\.([a-zA-Z_][a-zA-Z0-9_]*)\)/g;

/**
 * The controller fails every run of an agent whose prompt names an unknown
 * parameter; names match exactly. `$(workflow.<name>)` comes from the plan, so
 * it is not checked.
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
    defaultValue:
      (!parameter.required && parameter.defaultValue.trim()) || undefined,
    required: parameter.required || undefined,
  }));

export const parametersSchema = (t: TFunction, savedNames: string[] = []) =>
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
              return (
                this.parent?.required === true ||
                isValidParameterDefault(type, value ?? "")
              );
            }
          ),
      })
    )
    .defined()
    .test(
      "unique-parameter-names",
      t("agentic.agent.validation.parameterNameDuplicate"),
      function (parameters) {
        const index = findDuplicateParameterIndex(parameters ?? [], savedNames);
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
  isInitiallyExpanded: boolean;
  isDisabled?: boolean;
}

export const AgentParametersField: React.FC<AgentParametersFieldProps> = ({
  control,
  isInitiallyExpanded,
  isDisabled = false,
}) => {
  const { t } = useTranslation();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "parameters",
  });
  const rows = useWatch({ control, name: "parameters" });
  const addButtonRef = React.useRef<HTMLButtonElement>(null);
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
          actions={
            <Button
              ref={addButtonRef}
              type="button"
              variant={ButtonVariant.secondary}
              isDisabled={isDisabled}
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
        <FormFieldGroup
          key={field.id}
          header={
            <FormFieldGroupHeader
              titleText={{
                text: t("agentic.agent.parameterN", { n: index + 1 }),
                id: `agent-parameter-${index}-title`,
              }}
              actions={
                <Button
                  type="button"
                  variant={ButtonVariant.plain}
                  icon={<MinusCircleIcon />}
                  aria-label={t("agentic.agent.removeParameter", {
                    n: index + 1,
                  })}
                  isDisabled={isDisabled}
                  onClick={() => {
                    remove(index);
                    // The pressed button is removed with its row, and the focus
                    // would be lost.
                    addButtonRef.current?.focus({ preventScroll: true });
                  }}
                />
              }
            />
          }
        >
          <Grid hasGutter md={4}>
            <HookFormPFTextInput
              control={control}
              name={`parameters.${index}.name`}
              label={t("agentic.agent.parameterName")}
              fieldId={`agent-parameter-${index}-name`}
              isRequired
              isDisabled={isDisabled}
            />
            <HookFormPFGroupController
              control={control}
              name={`parameters.${index}.type`}
              label={t("agentic.agent.parameterType")}
              fieldId={`agent-parameter-${index}-type`}
              renderInput={({ field: { value, onChange } }) => (
                <FormSelect
                  id={`agent-parameter-${index}-type`}
                  value={value}
                  isDisabled={isDisabled}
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
            <HookFormPFTextInput
              control={control}
              name={`parameters.${index}.defaultValue`}
              label={t("agentic.agent.parameterDefault")}
              fieldId={`agent-parameter-${index}-default`}
              isDisabled={isDisabled}
              {...(rows[index]?.required && { isDisabled: true, value: "" })}
            />
            <GridItem span={12}>
              <HookFormPFGroupController
                control={control}
                name={`parameters.${index}.required`}
                fieldId={`agent-parameter-${index}-required`}
                renderInput={({ field: { value, onChange } }) => (
                  <Checkbox
                    id={`agent-parameter-${index}-required`}
                    label={t("agentic.agent.parameterRequired")}
                    isChecked={value === true}
                    isDisabled={isDisabled}
                    onChange={(_event, checked) => onChange(checked)}
                  />
                )}
              />
            </GridItem>
            <GridItem span={12}>
              <HookFormPFTextInput
                control={control}
                name={`parameters.${index}.description`}
                label={t("terms.description")}
                fieldId={`agent-parameter-${index}-description`}
                isDisabled={isDisabled}
              />
            </GridItem>
          </Grid>
        </FormFieldGroup>
      ))}
    </ControlledFormFieldGroupExpandable>
  );
};
