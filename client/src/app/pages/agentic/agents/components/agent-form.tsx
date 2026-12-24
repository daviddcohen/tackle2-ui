import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { isEqual, pickBy } from "lodash-es";
import { FieldPath, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { array, lazy, object, string } from "yup";
import {
  Alert,
  Button,
  ButtonVariant,
  Form,
  FormHelperText,
  FormSection,
  HelperText,
  HelperTextItem,
  ModalBody,
  ModalFooter,
} from "@patternfly/react-core";

import { AdminPaths } from "@app/Paths";
import {
  Agent,
  AgentRequest,
  EntityId,
  agentHasNoModel,
  agenticErrorReason,
  isUsableModel,
  toResourceName,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { adminViewScopes } from "@app/auth/roles-to-scopes";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import {
  changesOf,
  inOpenModal,
  withSavedOptions,
} from "@app/pages/agentic/components/picker-menu";
import { PickerMultiSelect } from "@app/pages/agentic/components/picker-multi-select";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import { isTakenName } from "@app/pages/agentic/components/taken-name";
import {
  useCreateAgentMutation,
  useFetchAgents,
  useFetchModels,
  useFetchSkillCollections,
  useFetchSkills,
  useUpdateAgentMutation,
} from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

import {
  AgentParametersField,
  ParameterFormValue,
  findUndeclaredPromptReferences,
  parametersSchema,
  toAgentParameters,
  toParameterFormValues,
} from "./agent-parameters-field";

export const GoToModelsLink: React.FC = () => {
  const { t } = useTranslation();
  const link = useLinkComponent(AdminPaths.models);
  return (
    <Button variant="link" isInline component={link}>
      {t("agentic.plan.viewModels")}
    </Button>
  );
};

export interface AgentFormValues {
  name: string;
  description: string;
  model: EntityId;
  skills: EntityId[];
  skillCollections: EntityId[];
  prompt: string;
  capabilities: string;
  parameters: ParameterFormValue[];
}

export interface AgentFormProps {
  agent: Agent | null;
  onClose: () => void;
}

export const AgentForm: React.FC<AgentFormProps> = ({ agent, onClose }) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);

  const { agents } = useFetchAgents();
  // Names the Hub refused as taken: the list shows the managed agents only.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);
  const {
    models,
    isSuccess: hasGateways,
    fetchError: modelsError,
  } = useFetchModels();
  const canViewModels = useHasSomeScopes(adminViewScopes);
  const { skills: availableSkills, fetchError: skillsError } = useFetchSkills();
  const {
    skillCollections: availableSkillCollections,
    fetchError: skillCollectionsError,
  } = useFetchSkillCollections();

  // An edit keeps the agent's model, even one that agents cannot use now.
  const usableGateways = models.filter(
    (gateway) => isUsableModel(gateway) || gateway.id === agent?.model.id
  );
  const gatewayOptions = withSavedOptions(
    usableGateways.map((gateway) => ({
      value: gateway.id,
      label: t("agentic.agent.modelOption", {
        model: gateway.name,
        provider: gateway.provider.name,
      }),
      optionProps:
        capabilities.defaultModel && gateway.isOrganizationDefault
          ? { description: t("agentic.agent.modelDefault") }
          : undefined,
    })),
    agent != null && !agentHasNoModel(agent) ? [agent.model] : []
  );
  const hasNoUsableModel = hasGateways && usableGateways.length === 0;
  const isGatewayUnavailable = modelsError != null && models.length === 0;
  const defaultGateway = capabilities.defaultModel
    ? models.find(
        (gateway) =>
          gateway.isOrganizationDefault &&
          gateway.verificationStatus === "verified"
      )
    : undefined;

  const skillOptions = withSavedOptions(
    availableSkills.map((s) => ({ value: s.id, label: s.name })),
    agent?.skills ?? []
  );
  const skillCollectionOptions = withSavedOptions(
    availableSkillCollections.map((collection) => ({
      value: collection.id,
      label: collection.name,
    })),
    agent?.skillCollections ?? []
  );

  // The operator reverts changes to its own agents, but leaves the model alone.
  const isModelOnly = agent?.operatorManaged === true;
  // A rename changes the display name only, which needs `entityDescriptions`.
  const isNameLocked =
    isModelOnly || (agent != null && !capabilities.entityDescriptions);
  const newNameSchema = string()
    .trim()
    .required(t("agentic.agent.validation.nameRequired"))
    .min(3, ({ min }) => t("agentic.common.nameMinimum", { min }))
    .max(120, ({ max }) => t("agentic.common.nameMaximum", { max }))
    // The resource name of a new agent comes from its letters and digits.
    .test(
      "resource-name",
      t("agentic.common.nameNoLetters"),
      (value) => agent != null || value == null || toResourceName(value) !== ""
    )
    .test(
      "Duplicate name",
      t("agentic.agent.validation.nameDuplicate"),
      (value) => !isTakenName(value, agents, agent?.id, takenNames)
    );

  const validationSchema = object().shape({
    // A kept name is not validated: one created outside the UI may not
    // meet the create rules.
    name: lazy((value?: string) =>
      agent != null && (isNameLocked || value?.trim() === agent.name.trim())
        ? string().defined()
        : newNameSchema
    ),
    description: string()
      .trim()
      .max(500, ({ max }) => t("agentic.common.descriptionMaximum", { max })),
    model: isModelOnly
      ? string().defined()
      : string().required(t("agentic.agent.validation.modelRequired")),
    skills: array().of(string().required()).defined(),
    skillCollections: array().of(string().required()).defined(),
    // Every $(agent.<name>) the prompt uses must be a declared parameter.
    prompt: string()
      .trim()
      .test("declared-parameters", function (value) {
        const names = (this.parent?.parameters ?? []).map(
          (parameter: { name?: string }) => parameter.name ?? ""
        );
        const undeclared = findUndeclaredPromptReferences(value ?? "", names);
        return undeclared.length === 0
          ? true
          : this.createError({
              message: t("agentic.agent.validation.promptUndeclaredParameter", {
                count: undeclared.length,
                references: undeclared
                  .map((name) => `$(agent.${name})`)
                  .join(", "),
              }),
            });
      }),
    capabilities: string().defined(),
    parameters: parametersSchema(
      t,
      agent?.parameters.map(({ name }) => name)
    ),
  });

  // The page can read the agent again while the form is open: a save sends
  // only what the user changed since it opened.
  const [openedValues] = React.useState<AgentFormValues>(() => ({
    name: agent?.name || "",
    description: agent?.description || "",
    model: agent?.model.id ?? "",
    skills: agent?.skills?.map((s) => s.id) || [],
    skillCollections:
      agent?.skillCollections?.map((collection) => collection.id) || [],
    prompt: agent?.prompt || "",
    capabilities: agent?.capabilities.join("\n") || "",
    parameters: toParameterFormValues(agent?.parameters ?? []),
  }));
  const {
    handleSubmit,
    formState: { isSubmitting, isValidating, isValid, isDirty },
    control,
    getValues,
    getFieldState,
    setValue,
    setError,
    trigger,
  } = useForm<AgentFormValues>({
    defaultValues: openedValues,
    resolver: yupResolver(validationSchema),
    mode: "all",
  });

  // Saved values can be wrong when they come from outside the UI. A field
  // shows its error once touched, so Save is never disabled without a reason.
  const isEdit = agent != null;
  React.useEffect(() => {
    if (!isEdit) return;
    const saved: FieldPath<AgentFormValues>[] = [
      "description",
      "model",
      "prompt",
      ...getValues("parameters").flatMap((_parameter, index) => [
        `parameters.${index}.name` as const,
        `parameters.${index}.defaultValue` as const,
      ]),
    ];
    void trigger(saved, { shouldTouch: true });
  }, [isEdit, getValues, trigger]);

  const selectedModel = useWatch({ control, name: "model" });
  // The prompt is checked against the parameter names.
  const parameterRows = useWatch({ control, name: "parameters" });
  const parameterNames = parameterRows
    .map((parameter) => parameter.name)
    .join("\n");
  React.useEffect(() => {
    void trigger("prompt");
  }, [parameterNames, trigger]);
  // Checks the parameters again when one changes, which also clears an error
  // from the Hub. A new type can make the default wrong, and a new name can
  // repeat a later row's. A new row does not start with an error for its name.
  const parameterValues = JSON.stringify(parameterRows);
  React.useEffect(() => {
    if (getFieldState("parameters").error?.type === "server") {
      void trigger("parameters");
      return;
    }
    void trigger(
      getValues("parameters").flatMap(({ name }, index) => [
        ...(name.trim() !== "" ? [`parameters.${index}.name` as const] : []),
        `parameters.${index}.defaultValue` as const,
      ])
    );
  }, [parameterValues, getFieldState, getValues, trigger]);
  const selectedGateway = models.find(
    (gateway) => gateway.id === selectedModel
  );
  const isSelectedModelUnverified =
    selectedGateway != null && !isUsableModel(selectedGateway);

  // A new agent starts on the organization default once the models load.
  const defaultGatewayId = defaultGateway?.id;
  React.useEffect(() => {
    if (
      agent == null &&
      defaultGatewayId != null &&
      getValues("model") === ""
    ) {
      setValue("model", defaultGatewayId, { shouldValidate: true });
    }
  }, [agent, defaultGatewayId, getValues, setValue]);

  const shownFields: (keyof AgentFormValues)[] = [
    "name",
    "model",
    "skills",
    "skillCollections",
    "prompt",
    "parameters",
    ...(capabilities.entityDescriptions ? ["description" as const] : []),
    ...(capabilities.agentCapabilities ? ["capabilities" as const] : []),
  ];

  const onSuccess = () => {
    pushNotification({
      title: agent ? t("agentic.agent.updated") : t("agentic.agent.created"),
      variant: "success",
    });
    onClose();
  };
  const onError = (error: AxiosError) => {
    const onField = saveFieldError(error, shownFields, {
      field: "name",
      message: t("agentic.agent.validation.nameDuplicate"),
    });
    if (onField != null) {
      if (agenticErrorReason(error) === "AlreadyExists") {
        setTakenNames((names) => [...names, getValues("name").trim()]);
      }
      setError(
        onField.field,
        { type: "server", message: onField.message },
        { shouldFocus: true }
      );
      return;
    }
    pushNotification({
      title: agent
        ? t("agentic.agent.updateFailed")
        : t("agentic.agent.createFailed"),
      message: getAxiosErrorMessage(error),
      variant: "danger",
    });
  };

  const { mutate: createAgent, isPending: isCreating } = useCreateAgentMutation(
    onSuccess,
    onError
  );
  const { mutate: updateAgent, isPending: isUpdating } = useUpdateAgentMutation(
    onSuccess,
    onError
  );
  const isSaving = isCreating || isUpdating;

  // A field the Hub does not store is hidden and stays empty, so an edit
  // does not send it.
  const toRequest = (formValues: AgentFormValues): AgentRequest => ({
    name: formValues.name.trim(),
    description: capabilities.entityDescriptions
      ? formValues.description.trim()
      : "",
    model: { id: formValues.model },
    skills: formValues.skills.map((id) => ({ id })),
    skillCollections: formValues.skillCollections.map((id) => ({ id })),
    prompt: formValues.prompt.trim(),
    capabilities: capabilities.agentCapabilities
      ? [
          ...new Set(
            formValues.capabilities
              .split("\n")
              .map((capability) => capability.trim())
              .filter(Boolean)
          ),
        ]
      : [],
    parameters: toAgentParameters(formValues.parameters),
  });

  const onSubmit = (formValues: AgentFormValues) => {
    const request = toRequest(formValues);
    if (agent) {
      const opened = toRequest(openedValues);
      updateAgent({
        id: agent.id,
        ...pickBy(
          request,
          (value, field) => !isEqual(value, opened[field as keyof AgentRequest])
        ),
        skills: changesOf(openedValues.skills, formValues.skills),
        skillCollections: changesOf(
          openedValues.skillCollections,
          formValues.skillCollections
        ),
      });
    } else {
      createAgent(request);
    }
  };

  return (
    <>
      <ModalBody>
        <Form id="agent-form" onSubmit={handleSubmit(onSubmit)}>
          {isModelOnly && (
            <Alert
              isInline
              variant="info"
              component="h2"
              title={t("agentic.agent.managedByKonveyor")}
            />
          )}
          <FormSection
            title={t("agentic.agent.sectionGeneral")}
            titleElement="h2"
          >
            <HookFormPFTextInput
              control={control}
              name="name"
              label={t("terms.name")}
              fieldId="agent-name"
              isRequired={!isNameLocked}
              isDisabled={isNameLocked}
              helperText={
                isNameLocked ? t("agentic.common.nameReadOnly") : undefined
              }
            />
            {capabilities.entityDescriptions && (
              <HookFormPFTextArea
                control={control}
                name="description"
                label={t("terms.description")}
                fieldId="agent-description"
                rows={2}
                resizeOrientation="vertical"
                isDisabled={isModelOnly}
              />
            )}
          </FormSection>
          <FormSection
            title={t("agentic.agent.sectionModelAndSkills")}
            titleElement="h2"
          >
            <HookFormPFGroupController
              control={control}
              name="model"
              label={t("terms.model")}
              fieldId="agent-gateways"
              isRequired={!isModelOnly}
              renderInput={({ field: { value, onChange } }) => (
                <>
                  <TypeaheadSelect
                    isDisabled={hasNoUsableModel || isGatewayUnavailable}
                    toggleId="gateway-select-toggle"
                    popperProps={{ appendTo: inOpenModal }}
                    toggleAriaLabel={t("agentic.agent.modelSelect")}
                    ariaLabel={t("terms.model")}
                    inputAriaLabel={t("terms.model")}
                    value={value}
                    options={gatewayOptions}
                    onSelect={(selection) => onChange(selection ?? "")}
                    placeholderText={t("agentic.agent.selectModel")}
                  />
                  {isGatewayUnavailable ? (
                    <FormHelperText>
                      <HelperText>
                        <HelperTextItem variant="error">
                          {t("agentic.agent.modelsUnavailable")}
                        </HelperTextItem>
                      </HelperText>
                    </FormHelperText>
                  ) : hasNoUsableModel ? (
                    <FormHelperText>
                      <HelperText>
                        <HelperTextItem>
                          {t("agentic.agent.noUsableModels")}
                          {canViewModels && (
                            <>
                              {" "}
                              <GoToModelsLink />
                            </>
                          )}
                        </HelperTextItem>
                      </HelperText>
                    </FormHelperText>
                  ) : isSelectedModelUnverified ? (
                    <FormHelperText>
                      <HelperText>
                        <HelperTextItem variant="warning">
                          {t("agentic.agent.modelNotVerifiedHelp")}
                        </HelperTextItem>
                      </HelperText>
                    </FormHelperText>
                  ) : null}
                </>
              )}
            />
            <HookFormPFGroupController
              control={control}
              name="skills"
              label={t("agentic.agent.skills")}
              fieldId="agent-skills"
              renderInput={({ field: { value } }) => (
                <PickerMultiSelect
                  toggleId="skills-select-toggle"
                  toggleAriaLabel={t("agentic.agent.skillsSelect")}
                  label={t("agentic.agent.skills")}
                  placeholder={t("agentic.agent.selectSkills")}
                  options={skillOptions}
                  isDisabled={isModelOnly}
                  unavailableText={
                    skillsError != null && availableSkills.length === 0
                      ? t("agentic.agent.testAddedSkillsUnavailable")
                      : undefined
                  }
                  value={value}
                  onChange={(ids) =>
                    setValue("skills", ids, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
              )}
            />
            <HookFormPFGroupController
              control={control}
              name="skillCollections"
              label={t("agentic.agent.skillCollections")}
              fieldId="agent-skill-collections"
              renderInput={({ field: { value } }) => (
                <PickerMultiSelect
                  toggleId="skill-collections-select-toggle"
                  toggleAriaLabel={t("agentic.agent.skillCollectionsSelect")}
                  label={t("agentic.agent.skillCollections")}
                  placeholder={t("agentic.agent.selectSkillCollections")}
                  options={skillCollectionOptions}
                  isDisabled={isModelOnly}
                  unavailableText={
                    skillCollectionsError != null &&
                    availableSkillCollections.length === 0
                      ? t("agentic.skill.skillCollectionsUnavailable")
                      : undefined
                  }
                  value={value}
                  onChange={(ids) =>
                    setValue("skillCollections", ids, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
              )}
            />
          </FormSection>
          <FormSection
            title={t("agentic.agent.sectionBehavior")}
            titleElement="h2"
          >
            <HookFormPFTextArea
              control={control}
              name="prompt"
              label={t("agentic.agent.personaPrompt")}
              fieldId="agent-prompt"
              helperText={t("agentic.agent.personaPromptHelp")}
              rows={5}
              resizeOrientation="vertical"
              isDisabled={isModelOnly}
            />
            {capabilities.agentCapabilities && (
              <HookFormPFTextArea
                control={control}
                name="capabilities"
                label={t("agentic.agent.capabilities")}
                fieldId="agent-capabilities"
                helperText={t("agentic.agent.capabilitiesHelp")}
                rows={3}
                resizeOrientation="vertical"
                isDisabled={isModelOnly}
              />
            )}
          </FormSection>
          <AgentParametersField
            control={control}
            isInitiallyExpanded={(agent?.parameters.length ?? 0) > 0}
            isDisabled={isModelOnly}
          />
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button
          type="submit"
          form="agent-form"
          id="submit"
          variant={ButtonVariant.primary}
          isDisabled={!isDirty || !isValid}
          // Not isDisabled: a disabled button loses focus.
          isAriaDisabled={isSubmitting || isValidating || isSaving}
        >
          {!agent ? t("actions.create") : t("actions.save")}
        </Button>
        <Button
          type="button"
          id="cancel"
          variant={ButtonVariant.link}
          isDisabled={isSubmitting || isValidating}
          onClick={onClose}
        >
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};
