import * as React from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { TextInput } from "@patternfly/react-core";

import { EntityRef, Model, Provider } from "@app/agentic";
import { providerTypeLabel } from "@app/agentic/adapters";
import { capabilities } from "@app/agentic/capabilities";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { statusPresentation } from "@app/pages/agentic/components/agentic-status";
import { inOpenModal } from "@app/pages/agentic/components/picker-menu";
import { useFetchAvailableModels } from "@app/queries/agentic";
import { universalComparator } from "@app/utils/utils";

interface ModelProviderValues {
  providerId: string;
  model: string;
}

interface ModelProviderFieldsProps {
  providers: Provider[];
  /** The edited model's provider, which may have no Provider resource. */
  savedProvider?: EntityRef & Pick<Model, "isRuntimeProvider" | "endpoint">;
  isProviderReadOnly?: boolean;
}

/** Keeps a saved value selectable when the options no longer list it. */
const withCurrent = (options: FilterSelectOptionProps[], current: string) =>
  current === "" || options.some((option) => option.value === current)
    ? options
    : [{ value: current, label: current }, ...options];

/**
 * The model form's Provider and Model ID, inside its `FormProvider`. The model
 * ID is picked from what the provider lists or typed; it is a text field when
 * there is no list.
 */
export const ModelProviderFields: React.FC<ModelProviderFieldsProps> = ({
  providers,
  savedProvider,
  isProviderReadOnly = false,
}) => {
  const { t } = useTranslation();
  const { control, getValues, setValue, clearErrors } =
    useFormContext<ModelProviderValues>();
  const providerId = useWatch({ control, name: "providerId" });
  const modelId = useWatch({ control, name: "model" });
  const hasProviders = capabilities.providers;
  const selectedProvider = hasProviders
    ? providers.find((provider) => provider.id === providerId)
    : undefined;
  const {
    availableModels,
    isLoading: isListLoading,
    isSuccess: isListed,
    fetchError: listError,
  } = useFetchAvailableModels(selectedProvider?.id);
  const isRuntimeProvider =
    savedProvider?.isRuntimeProvider === true && providerId === "";
  const isModelTyped =
    !hasProviders ||
    isRuntimeProvider ||
    (selectedProvider != null &&
      ((isListed && availableModels.length === 0) || listError != null));

  const providerOptions: FilterSelectOptionProps[] = [...providers]
    .sort((a, b) => universalComparator(a.name, b.name))
    .map((provider) => ({
      value: provider.id,
      label: provider.name,
      optionProps: {
        description: t("agentic.model.providerOptionDescription", {
          type: providerTypeLabel(t, provider.providerType),
          status: t(
            statusPresentation.verification[provider.verificationStatus]
              .labelKey
          ),
        }),
      },
    }));

  // The cleared model ID is not an error until the user leaves it empty.
  const onProviderSelect = (next: string) => {
    if (hasProviders && next !== getValues("providerId")) {
      setValue("model", "", { shouldDirty: true });
      clearErrors("model");
    }
  };

  const setOnHub = isProviderReadOnly
    ? t("agentic.model.providerReadOnly")
    : isRuntimeProvider
      ? t("agentic.model.providerRuntime", { provider: savedProvider?.name })
      : undefined;
  const endpoint = setOnHub
    ? savedProvider?.endpoint
    : selectedProvider?.endpoint;
  const providerHelp = (setOnHub || endpoint) && (
    <>
      {setOnHub}
      {setOnHub && endpoint && <br />}
      {endpoint && t("agentic.model.providerEndpoint", { endpoint })}
    </>
  );

  const modelHelp =
    selectedProvider != null && listError != null
      ? t("agentic.model.modelListFailed")
      : isModelTyped
        ? t("agentic.model.modelIdHelp")
        : undefined;

  return (
    <>
      <HookFormPFGroupController
        control={control}
        name="providerId"
        label={t("terms.provider")}
        fieldId="model-provider"
        isRequired={!isProviderReadOnly && !savedProvider?.isRuntimeProvider}
        helperText={providerHelp}
        renderInput={({ field: { value, onChange } }) =>
          isProviderReadOnly ? (
            <TextInput
              id="model-provider"
              aria-describedby="model-provider-helper"
              value={savedProvider?.name ?? value}
              readOnlyVariant="default"
            />
          ) : (
            <TypeaheadSelect
              toggleId="model-provider-select"
              popperProps={{ appendTo: inOpenModal }}
              toggleAriaLabel={t("agentic.model.providerSelect")}
              ariaLabel={t("terms.provider")}
              inputAriaLabel={t("terms.provider")}
              inputAriaDescribedBy="model-provider-helper"
              value={value}
              options={providerOptions}
              onSelect={(selection) => {
                onProviderSelect(selection ?? "");
                onChange(selection ?? "");
              }}
              placeholderText={t("agentic.model.providerPlaceholder")}
            />
          )
        }
      />
      {isModelTyped ? (
        <HookFormPFTextInput
          control={control}
          name="model"
          label={t("agentic.model.modelId")}
          fieldId="model-id"
          isRequired
          helperText={modelHelp}
        />
      ) : (
        <HookFormPFGroupController
          control={control}
          name="model"
          label={t("agentic.model.modelId")}
          fieldId="model-id"
          isRequired
          helperText={modelHelp}
          renderInput={({ field: { value, onChange } }) => (
            <TypeaheadSelect
              toggleId="model-id-select"
              popperProps={{ appendTo: inOpenModal }}
              toggleAriaLabel={t("agentic.model.modelSelect")}
              ariaLabel={t("agentic.model.modelId")}
              inputAriaLabel={t("agentic.model.modelId")}
              {...(modelHelp != null && {
                inputAriaDescribedBy: "model-id-helper",
              })}
              value={value}
              options={withCurrent(
                availableModels.map((available) => ({
                  value: available.id,
                  // An OpenAI-compatible list names a model by its id only.
                  label:
                    available.displayName === available.id
                      ? available.id
                      : t("agentic.model.modelIdOption", {
                          name: available.displayName,
                          id: available.id,
                        }),
                })),
                modelId
              )}
              onSelect={(selection) => onChange(selection ?? "")}
              createOptionLabel={(input) =>
                t("agentic.model.modelIdCreate", { id: input })
              }
              placeholderText={
                isListLoading
                  ? t("agentic.model.modelsLoading")
                  : t("agentic.model.modelPlaceholder")
              }
              isDisabled={!selectedProvider || isListLoading}
            />
          )}
        />
      )}
    </>
  );
};
