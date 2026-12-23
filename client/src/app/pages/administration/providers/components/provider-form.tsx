import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { object, string } from "yup";
import {
  Button,
  ButtonVariant,
  Form,
  ModalBody,
  ModalFooter,
  Stack,
} from "@patternfly/react-core";

import { AdminPaths } from "@app/Paths";
import {
  Provider,
  ProviderRequest,
  ProviderType,
  agenticErrorReason,
  toResourceName,
} from "@app/agentic";
import {
  PROVIDER_TYPES,
  providerTypeLabel,
  toProviderTypeId,
} from "@app/agentic/adapters";
import { providerCredentialOf } from "@app/api/agentic/proposed";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import SimpleSelect from "@app/components/FilterToolbar/components/SimpleSelect";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useIdentityKind } from "@app/hooks/useIdentityKind";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { inOpenModal } from "@app/pages/agentic/components/picker-menu";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import { EntityStatusAlert } from "@app/pages/agentic/models/components/entity-status-alert";
import { verificationStatusText } from "@app/pages/agentic/models/components/status-text";
import {
  useCreateProviderMutation,
  useFetchProviders,
  useUpdateProviderMutation,
} from "@app/queries/agentic";
import { useFetchIdentities } from "@app/queries/identities";
import {
  duplicateNameCheck,
  getAxiosErrorMessage,
  hasUrlUserInfo,
} from "@app/utils/utils";

/** The types whose endpoint gives the region. */
const REGIONAL_TYPES: readonly string[] = ["gcp_vertex_ai", "aws_bedrock"];

const ENDPOINT_EXAMPLES: Partial<Record<ProviderType, string>> = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com",
  xai: "https://api.x.ai",
  gcp_vertex_ai: "https://us-central1-aiplatform.googleapis.com",
  aws_bedrock: "https://bedrock-runtime.us-east-1.amazonaws.com",
  azure_openai: "https://my-resource.openai.azure.com/openai",
  ollama: "http://ollama:11434",
};

/** The types of a service that may have no authentication. */
const ANY_KEY_TYPES: readonly string[] = ["ollama", "other"];

/**
 * Unlike `isValidStandardUrl` this takes a host without a dot, such as a
 * Service in the cluster (`http://ollama:11434`).
 */
const isEndpointUrl = (value: string) => {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.hostname !== ""
    );
  } catch {
    return false;
  }
};

export interface ProviderFormValues {
  name: string;
  description: string;
  providerType: string;
  endpoint: string;
  credentialId: string;
}

const SERVER_CHECKED_FIELDS = [
  "name",
  "description",
  "providerType",
  "endpoint",
  "credentialId",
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
  const { identities, isSuccess: isIdentitiesLoaded } = useFetchIdentities();
  const { kindLabels } = useIdentityKind();
  const credentialsLink = useLinkComponent(AdminPaths.identities);
  // Names the Hub refused as taken, which the list may not show yet.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);

  // A provider made outside the UI can have a type in another spelling
  // (`aws-bedrock`), or one that is not in the list, which it keeps.
  const typeOptions: FilterSelectOptionProps[] = PROVIDER_TYPES.map((type) => ({
    value: type,
    label: providerTypeLabel(t, type),
    optionProps:
      type === "other"
        ? { description: t("agentic.provider.otherDescription") }
        : undefined,
  }));
  const currentType =
    provider != null
      ? (toProviderTypeId(provider.providerType) ?? provider.providerType)
      : undefined;
  if (
    currentType != null &&
    !typeOptions.some((o) => o.value === currentType)
  ) {
    typeOptions.push({ value: currentType, label: currentType });
  }

  const validationSchema = object({
    name: string()
      .trim()
      .required(t("agentic.provider.validation.nameRequired"))
      .max(120, ({ max }) => t("agentic.common.nameMaximum", { max }))
      // The resource name of a new provider comes from its letters and digits.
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
      .max(500, ({ max }) => t("agentic.common.descriptionMaximum", { max })),
    providerType: string()
      .required(t("agentic.provider.validation.typeRequired"))
      .oneOf(
        typeOptions.map((option) => option.value),
        t("agentic.provider.validation.typeRequired")
      ),
    endpoint: string()
      .trim()
      .required(t("agentic.provider.validation.endpointRequired"))
      .max(2048, t("agentic.provider.validation.endpointUrl"))
      .test(
        "url",
        t("agentic.provider.validation.endpointUrl"),
        (value) => value == null || isEndpointUrl(value.trim())
      )
      .test(
        "no-user-info",
        t("agentic.common.urlUserInfo"),
        (value) => value == null || !hasUrlUserInfo(value.trim())
      ),
    // Vertex AI and Bedrock can use the cluster's own cloud identity.
    credentialId: string()
      .trim()
      .when("providerType", {
        is: (type: string) => providerCredentialOf(type).isRequired,
        then: (schema) =>
          schema.required(t("agentic.provider.validation.credentialRequired")),
      }),
  });

  const {
    control,
    handleSubmit,
    getValues,
    setError,
    setValue,
    trigger,
    formState: { isDirty, isSubmitting, isValid, isValidating },
  } = useForm<ProviderFormValues>({
    defaultValues: {
      name: provider?.name ?? "",
      description: provider?.description ?? "",
      providerType: currentType ?? "anthropic",
      endpoint: provider?.endpoint ?? "",
      credentialId:
        provider?.credential != null ? String(provider.credential.id) : "",
    },
    resolver: yupResolver(validationSchema),
    mode: "all",
  });

  // A stored endpoint with a password in it shows its error at once, since
  // Save stays disabled until it is gone.
  const storedEndpoint = provider?.endpoint;
  React.useEffect(() => {
    if (storedEndpoint && hasUrlUserInfo(storedEndpoint)) {
      void trigger("endpoint", { shouldTouch: true });
    }
  }, [storedEndpoint, trigger]);

  const onSuccess = () => {
    pushNotification({
      title: provider
        ? t("agentic.provider.updated")
        : t("agentic.provider.created"),
      variant: "success",
    });
    onClose();
  };
  const onError = (error: AxiosError) => {
    const onField = saveFieldError(error, SERVER_CHECKED_FIELDS, {
      field: "name",
      message: t("agentic.provider.validation.nameDuplicate"),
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
    const credentialId = Number(values.credentialId);
    const request: ProviderRequest = {
      name: values.name.trim(),
      description: values.description.trim(),
      providerType: values.providerType as ProviderType,
      endpoint: values.endpoint.trim(),
      credential:
        values.credentialId !== "" && Number.isFinite(credentialId)
          ? { id: credentialId }
          : undefined,
    };
    if (provider) updateProvider({ id: provider.id, ...request });
    else createProvider(request);
  };

  const isSaving = isCreating || isUpdating;
  const selectedType = useWatch({ control, name: "providerType" });
  const endpointExample = ENDPOINT_EXAMPLES[selectedType as ProviderType];

  const credentialRule = providerCredentialOf(selectedType);
  // The Credentials page labels this kind for Jira, so the helper text names
  // it in its own words.
  const isApiKey = credentialRule.kind === "bearer";
  const credentialKind = kindLabels[credentialRule.kind] ?? credentialRule.kind;
  const kindOfCredential = (id: string) =>
    identities.find((identity) => String(identity.id) === id)?.kind ??
    (provider?.credential != null && String(provider.credential.id) === id
      ? providerCredentialOf(provider.providerType).kind
      : undefined);
  const credentialOptions: FilterSelectOptionProps[] = identities
    .filter((identity) => identity.kind === credentialRule.kind)
    .map(({ id, name }) => ({ value: String(id), label: name }));
  // The current credential stays selectable when the Hub no longer lists it.
  const currentCredential = provider?.credential;
  if (
    currentCredential != null &&
    kindOfCredential(String(currentCredential.id)) === credentialRule.kind &&
    !credentialOptions.some(
      (option) => option.value === String(currentCredential.id)
    )
  ) {
    credentialOptions.unshift({
      value: String(currentCredential.id),
      label: currentCredential.name,
    });
  }
  const hasNoCredentials = isIdentitiesLoaded && credentialOptions.length === 0;
  const credentialNote = ANY_KEY_TYPES.includes(selectedType)
    ? ` ${t("agentic.provider.credentialAnyKey")}`
    : !credentialRule.isRequired
      ? ` ${t("agentic.provider.credentialOptional")}`
      : "";
  const credentialHelp = !hasNoCredentials ? (
    (isApiKey
      ? t("agentic.provider.credentialApiKey")
      : t("agentic.provider.credentialHelp", { kind: credentialKind })) +
    credentialNote
  ) : (
    <>
      {isApiKey
        ? t("agentic.provider.credentialNoneApiKey")
        : t("agentic.provider.credentialNone", { kind: credentialKind })}{" "}
      <Button variant="link" isInline component={credentialsLink}>
        {t("agentic.provider.credentialCreate")}
      </Button>
      {credentialNote}
    </>
  );

  return (
    <>
      <ModalBody>
        <Stack hasGutter>
          {provider != null && (
            <EntityStatusAlert
              status={provider.verificationStatus}
              title={t("agentic.provider.unreachableTitle")}
              statusText={verificationStatusText(provider, {
                unreachable: t("agentic.provider.statusAlertAction"),
              })}
            />
          )}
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
                  ariaLabel={t("agentic.provider.providerType")}
                  toggleAriaLabel={t("agentic.runWizard.selectValue", {
                    label: t("agentic.provider.providerType"),
                    value: typeOptions.find((option) => option.value === value)
                      ?.label,
                  })}
                  value={value}
                  options={typeOptions}
                  onSelect={(selection) => {
                    onChange(selection);
                    // A credential of another kind does not fit the new type.
                    const credentialId = getValues("credentialId");
                    if (
                      credentialId !== "" &&
                      kindOfCredential(credentialId) !==
                        providerCredentialOf(selection).kind
                    ) {
                      setValue("credentialId", "", { shouldValidate: true });
                    } else {
                      // Whether a credential is required follows the type.
                      void trigger("credentialId");
                    }
                  }}
                  placeholderText={t(
                    "agentic.provider.providerTypePlaceholder"
                  )}
                  isScrollable={false}
                  // As wide as the field, so Other's description wraps on a phone.
                  popperProps={{ width: "trigger", appendTo: inOpenModal }}
                />
              )}
            />
            <HookFormPFTextInput
              control={control}
              name="endpoint"
              label={t("agentic.provider.endpoint")}
              fieldId="provider-endpoint"
              type="url"
              helperText={
                endpointExample != null
                  ? REGIONAL_TYPES.includes(selectedType)
                    ? t("agentic.provider.endpointHelpRegional", {
                        example: endpointExample,
                      })
                    : t("agentic.provider.endpointHelp", {
                        example: endpointExample,
                      })
                  : t("agentic.provider.endpointHelpPlain")
              }
              isRequired
            />
            <HookFormPFGroupController
              control={control}
              name="credentialId"
              label={t("agentic.provider.credential")}
              fieldId="provider-credential"
              isRequired={credentialRule.isRequired}
              helperText={credentialHelp}
              renderInput={({ field: { value, onChange } }) => (
                <TypeaheadSelect
                  toggleId="provider-credential-select"
                  popperProps={{ appendTo: inOpenModal }}
                  toggleAriaLabel={t("agentic.provider.credentialSelect")}
                  ariaLabel={t("agentic.provider.credential")}
                  inputAriaLabel={t("agentic.provider.credential")}
                  inputAriaDescribedBy="provider-credential-helper"
                  isRequired={credentialRule.isRequired}
                  value={value}
                  options={credentialOptions}
                  onSelect={(selection) => onChange(selection ?? "")}
                  placeholderText={t("agentic.provider.credentialPlaceholder")}
                />
              )}
            />
          </Form>
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button
          type="submit"
          form="provider-form"
          variant={ButtonVariant.primary}
          isDisabled={!isDirty || !isValid}
          // Not isDisabled: a disabled button loses focus.
          isAriaDisabled={isSubmitting || isValidating || isSaving}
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
