import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { array, object, string } from "yup";
import {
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
  isAgenticRequestError,
  isUsableModel,
  toResourceName,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { adminViewScopes } from "@app/auth/roles-to-scopes";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { MultiSelect } from "@app/components/FilterToolbar/components/MultiSelect";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import {
  PICKER_MENU_HEIGHT,
  PICKER_MENU_POPPER,
} from "@app/pages/agentic/components/picker-menu";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import {
  useCreateAgentMutation,
  useFetchAgents,
  useFetchModels,
  useFetchSkillCollections,
  useFetchSkills,
  useUpdateAgentMutation,
} from "@app/queries/agentic";
import { duplicateNameCheck, getAxiosErrorMessage } from "@app/utils/utils";

import {
  AgentParametersField,
  ParameterFormValue,
  findUndeclaredPromptReferences,
  parametersSchema,
  toAgentParameters,
  toParameterFormValues,
} from "./agent-parameters-field";

/** The link from the model helper to the Models page. */
const GoToModelsLink: React.FC = () => {
  const { t } = useTranslation();
  const link = useLinkComponent(AdminPaths.models);
  return (
    <Button variant="link" isInline component={link}>
      {t("agentic.agent.goToModels")}
    </Button>
  );
};

/** Relationships are held by id; names are only rendered from the options. */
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

/**
 * The form fields a failed save can point at. The Hub's refusal of a
 * parameter goes on the Parameters group, not on a row.
 */
type SaveErrorField = keyof AgentFormValues;

export interface AgentFormProps {
  agent: Agent | null;
  onClose: () => void;
  /** Shown above the form, for example the in-use consequence warning. */
  notice?: React.ReactNode;
}

/** The agent form as a modal body and footer; `AgentFormModal` is its shell. */
export const AgentForm: React.FC<AgentFormProps> = ({
  agent,
  onClose,
  notice,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);

  const { agents } = useFetchAgents();
  // Names the Hub answered as taken, which the list may not show: it lists
  // the managed agents only.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);
  const {
    models,
    isSuccess: hasGateways,
    fetchError: modelsError,
  } = useFetchModels();
  const canViewModels = useHasSomeScopes(adminViewScopes);
  const { skills: availableSkills } = useFetchSkills();
  const { skillCollections: availableSkillCollections } =
    useFetchSkillCollections();

  const onCreateSuccess = () => {
    pushNotification({
      title: t("agentic.agent.created"),
      variant: "success",
    });
    onClose();
  };

  // Models agents can use, plus the Agent's current Model so an edit never
  // loses it.
  const usableGateways = models.filter(
    (gateway) => isUsableModel(gateway) || gateway.id === agent?.model.id
  );
  const gatewayOptions: FilterSelectOptionProps[] = usableGateways.map(
    (gateway) => ({
      value: gateway.id,
      label: t("agentic.agent.modelOption", {
        model: gateway.name,
        provider: gateway.provider.name,
      }),
      // The organization default is marked, not renamed.
      optionProps:
        capabilities.defaultModel && gateway.isOrganizationDefault
          ? { description: t("agentic.agent.modelDefault") }
          : undefined,
    })
  );
  // Nothing to choose until a model is verified; never while loading.
  const hasNoUsableModel = hasGateways && usableGateways.length === 0;
  // A failed read is not "no verified models": it says so instead.
  const isGatewayUnavailable = modelsError != null && models.length === 0;
  // Without an organization default there is nothing to preselect.
  const defaultGateway = capabilities.defaultModel
    ? models.find(
        (gateway) =>
          gateway.isOrganizationDefault &&
          gateway.verificationStatus === "verified"
      )
    : undefined;

  const skillOptions: FilterSelectOptionProps[] = availableSkills.map((s) => ({
    value: s.id,
    label: s.name,
  }));
  const skillCollectionOptions: FilterSelectOptionProps[] =
    availableSkillCollections.map((collection) => ({
      value: collection.id,
      label: collection.name,
    }));

  const validationSchema = object().shape({
    // The name cannot change once created, so an edit does not validate it.
    name:
      agent != null
        ? string().defined()
        : string()
            .trim()
            .required(t("agentic.agent.validation.nameRequired"))
            .min(3, t("agentic.agent.validation.nameMinimum"))
            .max(120, t("agentic.agent.validation.nameMaximum"))
            // The Hub names the agent from its letters and digits.
            .test(
              "resource-name",
              t("agentic.common.nameNoLetters"),
              (value) => value == null || toResourceName(value) !== ""
            )
            .test(
              "Duplicate name",
              t("agentic.agent.validation.nameDuplicate"),
              (value) =>
                duplicateNameCheck(
                  [...agents, ...takenNames.map((name) => ({ name }))],
                  null,
                  value || ""
                )
            ),
    description: string()
      .trim()
      .max(500, t("agentic.agent.validation.descriptionMaximum")),
    model: string().required(t("agentic.agent.validation.modelRequired")),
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
    parameters: parametersSchema(t),
  });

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
    defaultValues: {
      name: agent?.name || "",
      description: agent?.description || "",
      model: agent?.model.id ?? "",
      skills: agent?.skills?.map((s) => s.id) || [],
      skillCollections:
        agent?.skillCollections?.map((collection) => collection.id) || [],
      prompt: agent?.prompt || "",
      capabilities: agent?.capabilities.join("\n") || "",
      parameters: toParameterFormValues(agent?.parameters ?? []),
    },
    resolver: yupResolver(validationSchema),
    mode: "all",
  });

  const selectedSkills = useWatch({ control, name: "skills" });
  const selectedSkillCollections = useWatch({
    control,
    name: "skillCollections",
  });
  const selectedModel = useWatch({ control, name: "model" });
  // The prompt is checked against the parameter names: check it again when
  // they change, and on open. The prompt is marked touched so its error
  // shows although the user did not edit it, and Save is never disabled
  // without a reason.
  const parameterRows = useWatch({ control, name: "parameters" });
  const parameterNames = parameterRows
    .map((parameter) => parameter.name)
    .join("\n");
  React.useEffect(() => {
    const prompt = getValues("prompt");
    if (prompt.trim() !== "") {
      setValue("prompt", prompt, { shouldTouch: true, shouldValidate: true });
    }
  }, [parameterNames, getValues, setValue]);
  // The Hub's refusal of the parameters holds until they change, as a
  // refused field's does until it is edited.
  const parameterValues = JSON.stringify(parameterRows);
  React.useEffect(() => {
    if (getFieldState("parameters").error?.type === "server") {
      void trigger("parameters");
    }
  }, [parameterValues, getFieldState, trigger]);
  const selectedGateway = models.find(
    (gateway) => gateway.id === selectedModel
  );
  const isSelectedModelUnverified =
    selectedGateway != null && !isUsableModel(selectedGateway);

  // A new agent starts on the organization default once the models load,
  // only when that model is verified. It is not a user change.
  const defaultGatewayId = defaultGateway?.id;
  React.useEffect(() => {
    if (agent == null && defaultGatewayId != null && !getValues("model")) {
      setValue("model", defaultGatewayId, { shouldValidate: true });
    }
  }, [agent, defaultGatewayId, getValues, setValue]);

  // Fields the Hub can name in a failed save that this form shows.
  const shownFields: SaveErrorField[] = [
    "name",
    "model",
    "skills",
    "skillCollections",
    "prompt",
    "parameters",
    ...(capabilities.entityDescriptions ? ["description" as const] : []),
    ...(capabilities.agentCapabilities ? ["capabilities" as const] : []),
  ];

  /** True when the failure is shown on its field instead of a toast. */
  const showOnField = (error: AxiosError) => {
    const onField = saveFieldError(error, shownFields, {
      name: t("agentic.agent.validation.nameDuplicate"),
    });
    if (onField == null) return false;
    setError(
      onField.field,
      { type: "server", message: onField.message },
      { shouldFocus: true }
    );
    return true;
  };

  const onCreateError = (error: AxiosError) => {
    if (
      isAgenticRequestError(error) &&
      error.agenticReason === "AlreadyExists"
    ) {
      // Retyping the name keeps the error: it is still taken.
      setTakenNames((names) => [...names, getValues("name").trim()]);
    }
    if (showOnField(error)) return;
    pushNotification({
      title: t("agentic.agent.createFailed"),
      message: getAxiosErrorMessage(error),
      variant: "danger",
    });
  };

  const onUpdateSuccess = () => {
    pushNotification({
      title: t("agentic.agent.updated"),
      variant: "success",
    });
    onClose();
  };

  const onUpdateError = (error: AxiosError) => {
    if (showOnField(error)) return;
    pushNotification({
      title: t("agentic.agent.updateFailed"),
      message: getAxiosErrorMessage(error),
      variant: "danger",
    });
  };

  const { mutate: createAgent, isPending: isCreating } = useCreateAgentMutation(
    onCreateSuccess,
    onCreateError
  );

  const { mutate: updateAgent, isPending: isUpdating } = useUpdateAgentMutation(
    onUpdateSuccess,
    onUpdateError
  );
  const isSaving = isCreating || isUpdating;

  const onSubmit = (formValues: AgentFormValues) => {
    // A field the server does not store is hidden, and sent empty.
    const payload: AgentRequest = {
      name: formValues.name.trim(),
      description: capabilities.entityDescriptions
        ? formValues.description.trim()
        : "",
      model: { id: formValues.model },
      skills: formValues.skills.map((id) => ({ id })),
      skillCollections: formValues.skillCollections.map((id) => ({ id })),
      prompt: formValues.prompt.trim(),
      capabilities: capabilities.agentCapabilities
        ? formValues.capabilities
            .split("\n")
            .map((capability) => capability.trim())
            .filter(Boolean)
        : [],
      parameters: toAgentParameters(formValues.parameters),
    };

    if (agent) {
      updateAgent({ id: agent.id, ...payload });
    } else {
      createAgent(payload);
    }
  };

  const handleSkillToggle = (value?: string) => {
    if (!value) return;
    setValue(
      "skills",
      selectedSkills.includes(value)
        ? selectedSkills.filter((skillId) => skillId !== value)
        : [...selectedSkills, value],
      { shouldDirty: true, shouldValidate: true }
    );
  };

  const handleSkillCollectionToggle = (value?: string) => {
    if (!value) return;
    setValue(
      "skillCollections",
      selectedSkillCollections.includes(value)
        ? selectedSkillCollections.filter(
            (collectionId) => collectionId !== value
          )
        : [...selectedSkillCollections, value],
      { shouldDirty: true, shouldValidate: true }
    );
  };

  return (
    <>
      <ModalBody>
        {notice}
        <Form id="agent-form" onSubmit={handleSubmit(onSubmit)}>
          <FormSection
            title={t("agentic.agent.sectionGeneral")}
            titleElement="h2"
          >
            {/* The name is set at creation: the Hub cannot rename an agent. */}
            <HookFormPFTextInput
              control={control}
              name="name"
              label={t("terms.name")}
              fieldId="agent-name"
              isRequired
              isDisabled={agent != null}
              helperText={
                agent != null ? t("agentic.common.nameReadOnly") : undefined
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
              label={t("agentic.agent.model")}
              fieldId="agent-gateways"
              isRequired
              helperText={
                hasNoUsableModel ||
                isGatewayUnavailable ||
                isSelectedModelUnverified
                  ? undefined
                  : t("agentic.agent.modelHelp")
              }
              renderInput={({ field: { value, onChange } }) => (
                <>
                  <TypeaheadSelect
                    isDisabled={hasNoUsableModel || isGatewayUnavailable}
                    toggleId="gateway-select-toggle"
                    toggleAriaLabel={t("agentic.agent.modelSelect")}
                    ariaLabel={t("agentic.agent.model")}
                    inputAriaLabel={t("agentic.agent.model")}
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
                          {t("agentic.agent.noVerifiedModels")}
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
              helperText={t("agentic.agent.skillsHelp")}
              renderInput={() => (
                <MultiSelect
                  toggleId="skills-select-toggle"
                  toggleAriaLabel={t("agentic.agent.skillsSelect")}
                  ariaLabel={t("agentic.agent.skills")}
                  inputAriaLabel={t("agentic.agent.skills")}
                  inputAriaDescribedBy="agent-skills-helper"
                  maxMenuHeight={PICKER_MENU_HEIGHT}
                  popperProps={PICKER_MENU_POPPER}
                  values={selectedSkills}
                  options={skillOptions}
                  hasCheckbox
                  hasBadge
                  hasChips
                  onSelect={(selection) => handleSkillToggle(selection)}
                  onClear={() =>
                    setValue("skills", [], {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                  placeholderText={t("agentic.agent.selectSkills")}
                />
              )}
            />
            <HookFormPFGroupController
              control={control}
              name="skillCollections"
              label={t("agentic.agent.skillCollections")}
              fieldId="agent-skill-collections"
              helperText={t("agentic.agent.skillCollectionsHelp")}
              renderInput={() => (
                <MultiSelect
                  toggleId="skill-collections-select-toggle"
                  toggleAriaLabel={t("agentic.agent.skillCollectionsSelect")}
                  ariaLabel={t("agentic.agent.skillCollections")}
                  inputAriaLabel={t("agentic.agent.skillCollections")}
                  inputAriaDescribedBy="agent-skill-collections-helper"
                  maxMenuHeight={PICKER_MENU_HEIGHT}
                  popperProps={PICKER_MENU_POPPER}
                  values={selectedSkillCollections}
                  options={skillCollectionOptions}
                  hasCheckbox
                  hasBadge
                  hasChips
                  onSelect={(selection) =>
                    handleSkillCollectionToggle(selection)
                  }
                  onClear={() =>
                    setValue("skillCollections", [], {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                  placeholderText={t("agentic.agent.selectSkillCollections")}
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
              />
            )}
          </FormSection>
          <AgentParametersField
            control={control}
            isInitiallyExpanded={(agent?.parameters.length ?? 0) > 0}
          />
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button
          type="submit"
          form="agent-form"
          id="submit"
          variant={ButtonVariant.primary}
          isDisabled={
            !isValid || isSubmitting || isValidating || !isDirty || isSaving
          }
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
