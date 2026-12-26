import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { lazy, object, string } from "yup";
import {
  Button,
  ButtonVariant,
  Form,
  ModalBody,
  ModalFooter,
  Stack,
} from "@patternfly/react-core";

import {
  ModelProjection,
  ModelRequest,
  agenticErrorReason,
  toResourceName,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import {
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import { isTakenName } from "@app/pages/agentic/components/taken-name";
import {
  useCreateModelMutation,
  useFetchAvailableModels,
  useFetchModels,
  useFetchProviders,
  useUpdateModelMutation,
} from "@app/queries/agentic";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { EntityStatusAlert } from "./entity-status-alert";
import { ModelProviderFields } from "./model-provider-fields";
import { verificationStatusText } from "./status-text";

interface FormValues {
  name: string;
  description: string;
  providerId: string;
  model: string;
}

interface ModelFormProps {
  model: ModelProjection | null;
  onClose: () => void;
  /**
   * Whether a save starts a new check of the model: the provider or model ID
   * changed. A new name or description does not start one.
   */
  onRecheckChange?: (isRecheck: boolean) => void;
}

export const ModelForm: React.FC<ModelFormProps> = ({
  model,
  onClose,
  onRecheckChange,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const isEdit = model != null;
  const hasDescription = capabilities.entityDescriptions;
  const hasProviders = capabilities.providers;
  // The endpoint and credential must match the provider and come from it, so
  // without Provider resources an edit keeps all three.
  const isProviderReadOnly = isEdit && !hasProviders;
  // A model made without a Provider resource can stay without one.
  const isProviderRequired = hasProviders && !model?.isRuntimeProvider;
  const { models } = useFetchModels();
  const { providers } = useFetchProviders();
  // Names the Hub refused as taken, which the list may not show yet.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);

  // A rename changes the display name only, which needs `entityDescriptions`.
  const isNameLocked = isEdit && !hasDescription;
  const newNameSchema = string()
    .trim()
    .required(t("agentic.model.validation.nameRequired"))
    .max(120, ({ max }) => t("agentic.common.nameMaximum", { max }))
    // The resource name of a new model comes from its letters and digits.
    .test(
      "resource-name",
      t("agentic.common.nameNoLetters"),
      (value) => isEdit || value == null || toResourceName(value) !== ""
    )
    .test(
      "duplicate-name",
      t("agentic.model.validation.nameDuplicate"),
      (value) => !isTakenName(value, models, model?.id, takenNames)
    );

  const validationSchema = object().shape({
    // A kept name is not validated: one created outside the UI may not meet
    // the create rules.
    name: lazy((value?: string) =>
      isEdit && (isNameLocked || value?.trim() === model.name.trim())
        ? string().defined()
        : newNameSchema
    ),
    description: string()
      .trim()
      .max(500, ({ max }) => t("agentic.common.descriptionMaximum", { max })),
    providerId: isProviderRequired
      ? string().trim().required(t("agentic.model.validation.providerRequired"))
      : string().trim(),
    model: string()
      .trim()
      .required(t("agentic.model.validation.modelRequired"))
      // A display name is not an id. A kept id is not validated.
      .test(
        "no-spaces",
        t("agentic.model.validation.modelNoSpaces"),
        (value) =>
          value == null ||
          !/\s/.test(value) ||
          (isEdit && value === model.model.trim())
      ),
  });

  const formMethods = useForm<FormValues>({
    defaultValues: {
      name: model?.name || "",
      description: model?.description || "",
      providerId:
        model != null && !model.isRuntimeProvider ? model.provider.id : "",
      model: model?.model || "",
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
  const providerId = useWatch({ control, name: "providerId" });
  const modelId = useWatch({ control, name: "model" });
  const isRecheck =
    model != null &&
    ((!isProviderReadOnly &&
      providerId !== (model.isRuntimeProvider ? "" : model.provider.id)) ||
      modelId.trim() !== model.model);
  React.useEffect(() => {
    onRecheckChange?.(isRecheck);
  }, [isRecheck, onRecheckChange]);
  const selectedProvider = hasProviders
    ? providers.find((candidate) => candidate.id === providerId)
    : undefined;
  const { availableModels } = useFetchAvailableModels(selectedProvider?.id);

  const onSuccess = () => {
    pushNotification({
      title: model ? t("agentic.model.updated") : t("agentic.model.created"),
      variant: "success",
    });
    onClose();
  };
  const editableFields = (
    ["name", "description", "providerId", "model"] as const
  ).filter(
    (field) =>
      (field !== "name" || !isNameLocked) &&
      (field !== "description" || hasDescription) &&
      (field !== "providerId" || !isProviderReadOnly)
  );
  const onError = (error: AxiosError) => {
    const onField = saveFieldError(error, editableFields, {
      field: "name",
      message: t("agentic.model.validation.nameDuplicate"),
    });
    if (onField != null) {
      if (agenticErrorReason(error) === "AlreadyExists") {
        setTakenNames((names) => [...names, getValues("name")]);
      }
      setError(
        onField.field,
        { type: "server", message: onField.message },
        { shouldFocus: true }
      );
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
    // With no provider in the request, `updateModel` keeps the stored one with
    // its endpoint and credential.
    const provider = hasProviders
      ? providers.find((candidate) => candidate.id === values.providerId)
      : undefined;
    const modelId = values.model.trim();
    // An unchanged model ID keeps its window, which an administrator may have
    // set.
    const contextWindow =
      provider != null && (!isEdit || modelId !== model.model)
        ? availableModels.find((available) => available.id === modelId)
            ?.contextWindow
        : undefined;
    const payload: ModelRequest = {
      name: isNameLocked ? model.name : values.name.trim(),
      ...(hasDescription ? { description: values.description.trim() } : {}),
      provider:
        provider != null
          ? {
              id: provider.id,
              providerType: provider.providerType,
              endpoint: provider.endpoint,
            }
          : undefined,
      model: modelId,
      ...(contextWindow != null ? { contextWindow } : {}),
    };

    if (isEdit) updateModel({ id: model.id, ...payload });
    else createModel(payload);
  };

  return (
    <>
      <ModalBody>
        <Stack hasGutter>
          {isEdit && (
            <EntityStatusAlert
              status={model.verificationStatus}
              title={t("agentic.model.unreachableTitle")}
              // Without a Provider resource the connection is set on the Hub.
              statusText={verificationStatusText(model, {
                unreachable:
                  hasProviders && !model.isRuntimeProvider
                    ? t("agentic.model.unreachableEffect")
                    : t("agentic.model.unreachableEffectHub"),
              })}
            />
          )}
          <FormProvider {...formMethods}>
            <Form id="model-form" onSubmit={handleSubmit(onSubmit)}>
              <HookFormPFTextInput
                control={control}
                name="name"
                label={t("terms.name")}
                fieldId="model-name"
                isRequired={!isNameLocked}
                isDisabled={isNameLocked}
                helperText={
                  isNameLocked ? t("agentic.common.nameReadOnly") : undefined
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
                savedProvider={
                  model != null
                    ? {
                        ...model.provider,
                        isRuntimeProvider: model.isRuntimeProvider,
                        endpoint: model.endpoint,
                      }
                    : undefined
                }
                isProviderReadOnly={isProviderReadOnly}
              />
            </Form>
          </FormProvider>
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button
          type="submit"
          form="model-form"
          variant={ButtonVariant.primary}
          isDisabled={!isDirty || !isValid}
          // Not isDisabled: a disabled button loses focus.
          isAriaDisabled={isSubmitting || isValidating || isSaving}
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
