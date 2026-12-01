import * as React from "react";
import { TFunction } from "i18next";
import { useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import { Provider } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { statusPresentation } from "@app/pages/agentic/components/agentic-status";
import { useFetchAvailableModels } from "@app/queries/agentic";

import {
  PROVIDER_CATALOG,
  catalogProviderLabel,
  toCatalogProviderId,
} from "./provider-catalog";

/** The Model form values these fields own. */
interface ModelProviderValues {
  providerId: string;
  model: string;
}

interface ModelProviderFieldsProps {
  /** The Provider resources, while `capabilities.providers` is on. */
  providers: Provider[];
  /** The edited Model's provider id. */
  savedProviderId?: string;
  /**
   * The provider cannot change: the form cannot change the endpoint and
   * credential that must match it.
   */
  isProviderReadOnly?: boolean;
}

/** Keeps a saved value selectable when the options no longer list it. */
const withCurrent = (options: FilterSelectOptionProps[], current: string) =>
  current === "" || options.some((option) => option.value === current)
    ? options
    : [{ value: current, label: current }, ...options];

/**
 * The runtime catalog as options. A saved id that names a catalog provider in
 * another spelling (`aws-bedrock` for `aws_bedrock`) is that provider's
 * option value, so the provider is offered once and a save keeps the
 * Gateway's spelling; any other saved id is offered as it is.
 */
const catalogOptions = (t: TFunction, savedProviderId: string) => {
  const savedCatalogId = toCatalogProviderId(savedProviderId);
  return withCurrent(
    PROVIDER_CATALOG.map((id) => ({
      value: id === savedCatalogId ? savedProviderId : id,
      label: catalogProviderLabel(t, id),
    })),
    savedProviderId
  );
};

/**
 * The Model form's Provider and Model ID, inside the form's `FormProvider`.
 *
 * With Provider resources (`capabilities.providers`) the provider is one of
 * them and the model ID one its endpoint offers; picking another provider
 * clears the model ID, which only makes sense for its provider. Without
 * them the provider comes from the fixed runtime catalog and the model ID
 * is typed, so changing the provider keeps what the user typed.
 */
export const ModelProviderFields: React.FC<ModelProviderFieldsProps> = ({
  providers,
  savedProviderId = "",
  isProviderReadOnly = false,
}) => {
  const { t } = useTranslation();
  const { control, getValues, setValue } =
    useFormContext<ModelProviderValues>();
  const providerId = useWatch({ control, name: "providerId" });
  const modelId = useWatch({ control, name: "model" });
  const hasProviders = capabilities.providers;
  const selectedProvider = hasProviders
    ? providers.find((provider) => provider.id === providerId)
    : undefined;
  const { availableModels } = useFetchAvailableModels(selectedProvider?.id);

  // Sorted by name; each option says its type and verification status.
  const providerOptions: FilterSelectOptionProps[] = hasProviders
    ? [...providers]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((provider) => ({
          value: provider.id,
          label: provider.name,
          optionProps: {
            description: t("agentic.model.providerOptionDescription", {
              type: t(`agentic.provider.types.${provider.providerType}`),
              status: t(
                statusPresentation.verification[provider.verificationStatus]
                  .labelKey
              ),
            }),
          },
        }))
    : catalogOptions(t, savedProviderId);

  const onProviderSelect = (next: string) => {
    if (hasProviders && next !== getValues("providerId")) {
      setValue("model", "", { shouldDirty: true, shouldValidate: true });
    }
  };

  return (
    <>
      <HookFormPFGroupController
        control={control}
        name="providerId"
        label={t("agentic.model.provider")}
        fieldId="model-provider"
        isRequired
        helperText={
          isProviderReadOnly
            ? t("agentic.model.providerReadOnly")
            : selectedProvider
              ? t("agentic.model.providerEndpoint", {
                  endpoint: selectedProvider.endpoint,
                })
              : t("agentic.model.providerHelp")
        }
        renderInput={({ field: { value, onChange } }) => (
          <TypeaheadSelect
            toggleId="model-provider-select"
            toggleAriaLabel={t("agentic.model.providerSelect")}
            ariaLabel={t("agentic.model.provider")}
            inputAriaLabel={t("agentic.model.provider")}
            inputAriaDescribedBy="model-provider-helper"
            value={value}
            options={providerOptions}
            onSelect={(selection) => {
              onProviderSelect(selection ?? "");
              onChange(selection ?? "");
            }}
            placeholderText={t("agentic.model.providerPlaceholder")}
            isDisabled={isProviderReadOnly}
          />
        )}
      />
      {hasProviders ? (
        <HookFormPFGroupController
          control={control}
          name="model"
          label={t("agentic.model.modelId")}
          fieldId="model-id"
          isRequired
          helperText={
            selectedProvider
              ? t("agentic.model.modelOffered", {
                  provider: selectedProvider.name,
                })
              : t("agentic.model.modelHelp")
          }
          renderInput={({ field: { value, onChange } }) => (
            <TypeaheadSelect
              toggleId="model-id-select"
              toggleAriaLabel={t("agentic.model.modelSelect")}
              ariaLabel={t("agentic.model.modelId")}
              inputAriaLabel={t("agentic.model.modelId")}
              value={value}
              options={withCurrent(
                availableModels.map((available) => ({
                  value: available.id,
                  label: t("agentic.model.modelIdOption", {
                    name: available.displayName,
                    id: available.id,
                  }),
                })),
                modelId
              )}
              onSelect={(selection) => onChange(selection ?? "")}
              placeholderText={t("agentic.model.modelPlaceholder")}
              isDisabled={!selectedProvider}
            />
          )}
        />
      ) : (
        <HookFormPFTextInput
          control={control}
          name="model"
          label={t("agentic.model.modelId")}
          fieldId="model-id"
          isRequired
          helperText={t("agentic.model.modelIdHelp")}
        />
      )}
    </>
  );
};
