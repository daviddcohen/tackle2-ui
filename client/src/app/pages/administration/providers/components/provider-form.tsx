import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { mixed, object, string } from "yup";
import {
  Button,
  ButtonVariant,
  Form,
  ModalBody,
  ModalFooter,
  Stack,
} from "@patternfly/react-core";

import {
  Provider,
  ProviderRequest,
  ProviderType,
  agenticErrorReason,
  toResourceName,
} from "@app/agentic";
import SimpleSelect from "@app/components/FilterToolbar/components/SimpleSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import { EntityStatusAlert } from "@app/pages/agentic/models/components/entity-status-alert";
import { verificationStatusText } from "@app/pages/agentic/models/components/status-text";
import {
  useCreateProviderMutation,
  useFetchModels,
  useFetchProviders,
  useUpdateProviderMutation,
} from "@app/queries/agentic";
import {
  duplicateNameCheck,
  formatDate,
  getAxiosErrorMessage,
  isValidStandardUrl,
} from "@app/utils/utils";

export const PROVIDER_TYPES: readonly ProviderType[] = [
  "anthropic",
  "azure_openai",
  "vertex",
  "ollama",
  "openai",
  "other",
];

export interface ProviderFormValues {
  name: string;
  description: string;
  providerType: ProviderType;
  endpoint: string;
}

/** The fields a failed save can point at: every field the form shows. */
const SERVER_CHECKED_FIELDS = [
  "name",
  "description",
  "providerType",
  "endpoint",
] as const;

interface ProviderFormProps {
  provider: Provider | null;
  onClose: () => void;
}

export const ProviderForm: React.FC<ProviderFormProps> = ({
  provider,
  onClose,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const { providers } = useFetchProviders();
  const {
    models,
    isSuccess: isModelsLoaded,
    fetchError: modelsError,
  } = useFetchModels();
  // Names the server answered as taken, which the loaded list may not show yet.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);

  const validationSchema = object({
    name: string()
      .trim()
      .required(t("agentic.provider.validation.nameRequired"))
      .max(120, t("agentic.provider.validation.nameMaximum"))
      // The Hub names a new provider from its letters and digits.
      .test(
        "resource-name",
        t("agentic.common.nameNoLetters"),
        (value) =>
          provider != null || value == null || toResourceName(value) !== ""
      )
      .test(
        "duplicate-name",
        t("agentic.provider.validation.nameDuplicate"),
        (value) =>
          duplicateNameCheck(
            [...providers, ...takenNames.map((name) => ({ name }))],
            provider,
            value ?? ""
          )
      ),
    description: string()
      .trim()
      .max(500, t("agentic.provider.validation.descriptionMaximum")),
    providerType: mixed<ProviderType>()
      .oneOf([...PROVIDER_TYPES])
      .required(),
    endpoint: string()
      .trim()
      .required(t("agentic.provider.validation.endpointRequired"))
      .max(2048, t("agentic.provider.validation.endpointUrl"))
      .test(
        "url",
        t("agentic.provider.validation.endpointUrl"),
        (value) => value == null || isValidStandardUrl(value.trim())
      ),
  });

  const {
    control,
    handleSubmit,
    getValues,
    setError,
    formState: { isDirty, isSubmitting, isValid, isValidating },
  } = useForm<ProviderFormValues>({
    defaultValues: {
      name: provider?.name ?? "",
      description: provider?.description ?? "",
      providerType: provider?.providerType ?? "anthropic",
      endpoint: provider?.endpoint ?? "",
    },
    resolver: yupResolver(validationSchema),
    mode: "all",
  });

  const onSuccess = () => {
    pushNotification({
      title: provider
        ? t("agentic.provider.updated")
        : t("agentic.provider.created"),
      variant: "success",
    });
    onClose();
  };
  // Keep the modal (and the input) open so the user can correct and retry.
  // A name the Hub already has, or a value it rejected, shows on its field.
  const onError = (error: AxiosError) => {
    const onField = saveFieldError(error, SERVER_CHECKED_FIELDS, {
      name: t("agentic.provider.validation.nameDuplicate"),
    });
    if (onField != null) {
      if (agenticErrorReason(error) === "AlreadyExists") {
        setTakenNames((names) => [...names, getValues("name")]);
      }
      setError(onField.field, { type: "server", message: onField.message });
      return;
    }
    pushNotification({
      title: provider
        ? t("agentic.provider.updateFailed")
        : t("agentic.provider.createFailed"),
      message: getAxiosErrorMessage(error),
      variant: "danger",
    });
  };
  const { mutate: createProvider, isPending: isCreating } =
    useCreateProviderMutation(onSuccess, onError);
  const { mutate: updateProvider, isPending: isUpdating } =
    useUpdateProviderMutation(onSuccess, onError);

  const onSubmit = (values: ProviderFormValues) => {
    const request: ProviderRequest = {
      name: values.name.trim(),
      description: values.description.trim(),
      providerType: values.providerType,
      endpoint: values.endpoint.trim(),
      credential: provider?.credential
        ? { id: provider.credential.id }
        : undefined,
    };
    if (provider) updateProvider({ id: provider.id, ...request });
    else createProvider(request);
  };

  const isSaving = isCreating || isUpdating;

  const statusAlert =
    provider != null ? (
      <EntityStatusAlert
        status={provider.verificationStatus}
        titles={{
          unreachable: t("agentic.provider.unreachableTitle"),
          pending: t("agentic.provider.pendingTitle"),
          notVerified: t("agentic.provider.notVerifiedTitle"),
        }}
        // Asking to fix the endpoint fits only an unreachable provider.
        statusText={verificationStatusText(provider, {
          unreachable: t("agentic.provider.statusAlertAction"),
        })}
        details={
          provider.lastVerified != null
            ? t("agentic.provider.lastVerified", {
                date: formatDate(new Date(provider.lastVerified)),
              })
            : undefined
        }
        usage={{
          isLoaded: isModelsLoaded,
          isError: modelsError != null,
          count: models.filter((model) => model.provider.id === provider.id)
            .length,
        }}
        usageMessages={{
          inUse: (count) => t("agentic.provider.inUse", { count }),
          unchecked: t("agentic.provider.editUsageUnchecked"),
        }}
      />
    ) : null;

  const form = (
    <Form id="provider-form" onSubmit={handleSubmit(onSubmit)}>
      <HookFormPFTextInput
        control={control}
        name="name"
        label={t("terms.name")}
        fieldId="provider-name"
        isRequired
      />
      <HookFormPFTextArea
        control={control}
        name="description"
        label={t("terms.description")}
        fieldId="provider-description"
        resizeOrientation="vertical"
      />
      <HookFormPFGroupController
        control={control}
        name="providerType"
        label={t("agentic.provider.providerType")}
        fieldId="provider-type"
        isRequired
        renderInput={({ field: { value, onChange } }) => (
          <SimpleSelect
            toggleId="provider-type-select"
            toggleAriaLabel={t("agentic.provider.providerType")}
            value={value}
            options={PROVIDER_TYPES.map((type) => ({
              value: type,
              label: t(`agentic.provider.types.${type}`),
            }))}
            onSelect={(selection) => onChange(selection)}
          />
        )}
      />
      <HookFormPFTextInput
        control={control}
        name="endpoint"
        label={t("agentic.provider.endpoint")}
        fieldId="provider-endpoint"
        type="url"
        helperText={t("agentic.provider.endpointHelp")}
        isRequired
      />
    </Form>
  );

  return (
    <>
      <ModalBody>
        <Stack hasGutter>
          {statusAlert}
          {form}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button
          type="submit"
          form="provider-form"
          variant={ButtonVariant.primary}
          isDisabled={
            !isDirty || !isValid || isSubmitting || isValidating || isSaving
          }
        >
          {provider ? t("actions.save") : t("actions.create")}
        </Button>
        <Button variant={ButtonVariant.link} onClick={onClose}>
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};
