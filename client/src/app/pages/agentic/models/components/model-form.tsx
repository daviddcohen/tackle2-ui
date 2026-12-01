import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { FormProvider, useForm } from "react-hook-form";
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
  ModelProjection,
  ModelRequest,
  agenticErrorReason,
  toResourceName,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { IdentityKind } from "@app/api/models";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import {
  useCreateModelMutation,
  useFetchAgentModelUses,
  useFetchModels,
  useFetchProviders,
  useUpdateModelMutation,
} from "@app/queries/agentic";
import { useFetchIdentities } from "@app/queries/identities";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { EntityStatusAlert } from "./entity-status-alert";
import { ModelProviderFields } from "./model-provider-fields";
import { verificationStatusText } from "./status-text";

/** Hub identity kinds that can hold a model provider's API key. */
export const MODEL_CREDENTIAL_KINDS: readonly IdentityKind[] = ["bearer"];

interface FormValues {
  name: string;
  description: string;
  providerId: string;
  model: string;
  credentialId: string;
}

/** The form field that edits a request field, where their names differ. */
const FORM_FIELD_OF_REQUEST_FIELD: Record<string, keyof FormValues> = {
  provider: "providerId",
  credential: "credentialId",
};

/**
 * True when `value` gives the same resource name as one of `names`: the Hub
 * names a Model's resource after its name, so "GPT 4o" and "gpt-4o" collide.
 */
const isTakenName = (value: string | undefined, names: readonly string[]) => {
  const resourceName = toResourceName(value ?? "");
  return (
    resourceName !== "" &&
    names.some((name) => toResourceName(name) === resourceName)
  );
};

interface ModelFormProps {
  model: ModelProjection | null;
  onClose: () => void;
}

export const ModelForm: React.FC<ModelFormProps> = ({ model, onClose }) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const isEdit = model != null;
  const hasDescription = capabilities.entityDescriptions;
  // Without Hub credentials an edit keeps the Model's existing credential
  // (the Gateway's Secret), so the field is not offered.
  const hasCredential = capabilities.modelCredentials;
  // The endpoint and credential must match the provider (the controller
  // probes the endpoint with the provider's auth header, and runs hand the
  // key to the provider's client). An edit keeps both unless the form sets
  // them, from a Provider resource and a Hub credential, so without those
  // the provider stays as it is.
  const isProviderReadOnly =
    isEdit && !(capabilities.providers && hasCredential);
  const { models } = useFetchModels();
  const { providers } = useFetchProviders();
  const { identities, isSuccess: isIdentitiesLoaded } = useFetchIdentities(
    false,
    hasCredential
  );
  const credentialsLink = useLinkComponent(AdminPaths.identities);
  // Every Agent's gateways, those the Agents list leaves out too.
  const {
    agentModelUses,
    isSuccess: isAgentsLoaded,
    fetchError: agentsError,
  } = useFetchAgentModelUses();
  // Names the Hub answered as taken, which the loaded list may not show yet.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);

  // Credentials are Hub identities that hold an API key. The Model's current
  // credential stays selectable even when the Hub no longer lists it.
  const credentialOptions: FilterSelectOptionProps[] = identities
    .filter((identity) => MODEL_CREDENTIAL_KINDS.includes(identity.kind))
    .map(({ id, name }) => ({ value: String(id), label: name }));
  const currentCredential = model?.credential;
  if (
    currentCredential != null &&
    !credentialOptions.some(
      (option) => option.value === String(currentCredential.id)
    )
  ) {
    credentialOptions.unshift({
      value: String(currentCredential.id),
      label: currentCredential.name,
    });
  }
  // A Model read from a backend that does not report its credential (the
  // Gateway references a Secret, see adapters/models.ts) can be edited
  // without choosing one; a new Model needs one.
  const isCredentialRequired =
    hasCredential && (model == null || model.credential != null);
  // Without any API-key credential the next step is to create one. The
  // group renders one helper item and an error would replace it, so the link
  // stays and "A credential is required." is not shown: Create stays disabled.
  const hasNoCredentials = isIdentitiesLoaded && credentialOptions.length === 0;

  const validationSchema = object().shape({
    // The name cannot change once created, so an edit does not validate it.
    name: isEdit
      ? string().defined()
      : string()
          .trim()
          .required(t("agentic.model.validation.nameRequired"))
          .max(120, t("agentic.model.validation.nameLength"))
          // The Hub names the model from its letters and digits.
          .test(
            "resource-name",
            t("agentic.common.nameNoLetters"),
            (value) => value == null || toResourceName(value) !== ""
          )
          .test(
            "duplicate-name",
            t("agentic.model.validation.nameDuplicate"),
            (value) =>
              !isTakenName(value, [
                ...models.map((other) => other.name),
                ...takenNames,
              ])
          ),
    description: string()
      .trim()
      .max(500, t("agentic.model.validation.descriptionMaximum")),
    providerId: string()
      .trim()
      .required(t("agentic.model.validation.providerRequired")),
    model: string()
      .trim()
      .required(t("agentic.model.validation.modelRequired")),
    credentialId: isCredentialRequired
      ? string()
          .trim()
          .required(t("agentic.model.validation.credentialRequired"))
      : string().trim(),
  });

  const formMethods = useForm<FormValues>({
    defaultValues: {
      name: model?.name || "",
      description: model?.description || "",
      providerId: model?.provider.id ?? "",
      model: model?.model || "",
      credentialId: model?.credential ? String(model.credential.id) : "",
    },
    resolver: yupResolver(validationSchema),
    mode: "all",
  });
  const {
    control,
    handleSubmit,
    getValues,
    setError,
    formState: { isDirty, isSubmitting, isValid, isValidating },
  } = formMethods;

  const onSuccess = () => {
    pushNotification({
      title: model ? t("agentic.model.updated") : t("agentic.model.created"),
      variant: "success",
    });
    onClose();
  };
  // The fields this form edits, where a failed save can point.
  const editableFields = (
    ["name", "description", "providerId", "model", "credentialId"] as const
  ).filter(
    (field) =>
      (field !== "name" || !isEdit) &&
      (field !== "description" || hasDescription) &&
      (field !== "credentialId" || hasCredential)
  );
  // A name the Hub already has, or a value it rejected, shows on its field.
  const onError = (error: AxiosError) => {
    const onField = saveFieldError(
      error,
      editableFields,
      { name: t("agentic.model.validation.nameDuplicate") },
      FORM_FIELD_OF_REQUEST_FIELD
    );
    if (onField != null) {
      if (agenticErrorReason(error) === "AlreadyExists") {
        setTakenNames((names) => [...names, getValues("name")]);
      }
      setError(onField.field, { type: "server", message: onField.message });
      return;
    }
    pushNotification({
      title: isEdit
        ? t("agentic.model.updateFailed")
        : t("agentic.model.createFailed"),
      message: getAxiosErrorMessage(error),
      variant: "danger",
    });
  };

  const { mutate: createModel, isPending: isCreating } = useCreateModelMutation(
    onSuccess,
    onError
  );
  const { mutate: updateModel, isPending: isUpdating } = useUpdateModelMutation(
    onSuccess,
    onError
  );
  const isSaving = isCreating || isUpdating;

  const onSubmit = (values: FormValues) => {
    // Without Provider resources there is no endpoint to send: an edit keeps
    // the Model's own.
    const provider = capabilities.providers
      ? providers.find((p) => p.id === values.providerId)
      : undefined;
    const credentialId = Number(values.credentialId);
    const payload: ModelRequest = {
      name: isEdit ? model.name : values.name.trim(),
      ...(hasDescription ? { description: values.description.trim() } : {}),
      provider: { id: values.providerId },
      model: values.model.trim(),
      endpoint: provider?.endpoint || undefined,
      credential:
        hasCredential &&
        values.credentialId !== "" &&
        Number.isFinite(credentialId)
          ? { id: credentialId }
          : undefined,
    };

    if (isEdit) updateModel({ id: model.id, ...payload });
    else createModel(payload);
  };

  const statusAlert = isEdit ? (
    <EntityStatusAlert
      status={model.verificationStatus}
      titles={{
        unreachable: t("agentic.model.unreachableTitle"),
        pending: t("agentic.model.pendingTitle"),
        notVerified: t("agentic.model.notVerifiedTitle"),
      }}
      // Asking to fix the endpoint fits only an unreachable model. Without
      // the Provider and credential fields there is nothing here to fix:
      // both are set on the Gateway on the Hub.
      statusText={verificationStatusText(model, {
        unreachable:
          capabilities.providers || hasCredential
            ? t("agentic.model.statusAlertAction")
            : t("agentic.model.statusAlertActionHub"),
        pending: t("agentic.model.pendingEffect"),
        notVerified: t("agentic.model.notVerifiedEffect"),
      })}
      usage={{
        isLoaded: isAgentsLoaded,
        isError: agentsError != null,
        count: agentModelUses.filter((agent) =>
          agent.modelIds.includes(model.id)
        ).length,
      }}
      usageMessages={{
        inUse: (count) => t("agentic.model.inUse", { count }),
        unchecked: t("agentic.model.editUsageUnchecked"),
      }}
    />
  ) : null;

  return (
    <>
      <ModalBody>
        <Stack hasGutter>
          {statusAlert}
          <FormProvider {...formMethods}>
            <Form id="model-form" onSubmit={handleSubmit(onSubmit)}>
              <HookFormPFTextInput
                control={control}
                name="name"
                label={t("terms.name")}
                fieldId="model-name"
                isRequired
                isDisabled={isEdit}
                helperText={
                  isEdit ? t("agentic.common.nameReadOnly") : undefined
                }
              />
              {hasDescription && (
                <HookFormPFTextArea
                  control={control}
                  name="description"
                  label={t("terms.description")}
                  fieldId="model-description"
                />
              )}
              <ModelProviderFields
                providers={providers}
                savedProviderId={model?.provider.id}
                isProviderReadOnly={isProviderReadOnly}
              />
              {hasCredential && (
                <HookFormPFGroupController
                  control={control}
                  name="credentialId"
                  label={t("agentic.model.credential")}
                  fieldId="model-credential"
                  errorsSuppressed={hasNoCredentials}
                  helperText={
                    hasNoCredentials ? (
                      <>
                        {t("agentic.model.credentialHelp")}{" "}
                        <Button
                          variant="link"
                          isInline
                          component={credentialsLink}
                        >
                          {t("agentic.model.credentialNone")}
                        </Button>
                      </>
                    ) : (
                      t("agentic.model.credentialHelp")
                    )
                  }
                  isRequired={isCredentialRequired}
                  renderInput={({ field: { value, onChange } }) => (
                    <TypeaheadSelect
                      toggleId="model-credential-select"
                      toggleAriaLabel={t("agentic.model.credentialSelect")}
                      ariaLabel={t("agentic.model.credential")}
                      inputAriaLabel={t("agentic.model.credential")}
                      value={value}
                      options={credentialOptions}
                      onSelect={(selection) => onChange(selection ?? "")}
                      placeholderText={t("agentic.model.credentialPlaceholder")}
                    />
                  )}
                />
              )}
            </Form>
          </FormProvider>
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button
          type="submit"
          form="model-form"
          variant={ButtonVariant.primary}
          isDisabled={
            !isDirty || !isValid || isSubmitting || isValidating || isSaving
          }
        >
          {model ? t("actions.save") : t("actions.create")}
        </Button>
        <Button variant={ButtonVariant.link} onClick={onClose}>
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};
