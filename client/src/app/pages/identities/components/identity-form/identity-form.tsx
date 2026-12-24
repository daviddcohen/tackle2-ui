import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { FormProvider, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as yup from "yup";
import {
  ActionGroup,
  Button,
  ButtonVariant,
  Form,
} from "@patternfly/react-core";

import { isAgenticEnabled } from "@app/Constants";
import { capabilities } from "@app/agentic/capabilities";
import {
  AWS_ACCESS_KEY_KIND,
  GCP_SERVICE_ACCOUNT_KIND,
  PROPOSED_IDENTITY_KINDS,
  ProposedIdentityKind,
} from "@app/api/agentic/proposed";
import { Identity, IdentityKind, IdentityKinds, New } from "@app/api/models";
import SimpleSelect from "@app/components/FilterToolbar/components/SimpleSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useIdentityKind } from "@app/hooks/useIdentityKind";
import {
  useCreateIdentityMutation,
  useFetchIdentities,
  useUpdateIdentityMutation,
} from "@app/queries/identities";
import { duplicateNameCheck, getAxiosErrorMessage } from "@app/utils/utils";

import { KindBearerTokenForm } from "./kind-bearer-token-form";
import { KindKeyFileForm } from "./kind-key-file-form";
import { KindMavenSettingsFileForm } from "./kind-maven-settings-file-form";
import { KindSimpleUsernamePasswordForm } from "./kind-simple-username-password-form";
import { KindSourceForm } from "./kind-source-form";

import "./identity-form.css";

type UserCredentials = "userpass" | "source";

/** A Hub kind, or a model provider kind the Hub does not define yet. */
type FormKind = IdentityKind | ProposedIdentityKind;

interface IdentityFormValues {
  name: string;
  description: string;
  kind: FormKind;
  default: boolean;

  settings: string;
  settingsFilename: string;

  userCredentials?: UserCredentials;
  user: string;
  password: string;
  key: string;
  keyFilename: string;
}

export interface IdentityFormProps {
  identity?: Identity;
  defaultIdentities?: Record<IdentityKind, Identity | undefined>;
  onClose: () => void;
}

export const IdentityForm: React.FC<IdentityFormProps> = ({
  identity,
  defaultIdentities,
  onClose,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const { kindFilterOptions } = useIdentityKind();

  const getUserCredentialsInitialValue = (
    identity?: Identity
  ): UserCredentials | undefined => {
    if ("source" === identity?.kind) {
      if (identity?.user && identity?.password) {
        return "userpass";
      } else {
        return "source";
      }
    } else {
      return undefined;
    }
  };

  const notifyError = (errorMessage: string) => {
    pushNotification({
      title: errorMessage,
      variant: "danger",
    });
  };

  const { mutate: createIdentity, isPending: isCreating } =
    useCreateIdentityMutation(
      (identity) => {
        pushNotification({
          title: t("toastr.success.createWhat", {
            what: identity.name,
            type: t("terms.credential"),
          }),
          variant: "success",
        });
      },
      (error) => notifyError(getAxiosErrorMessage(error))
    );

  const { mutate: updateIdentity, isPending: isUpdating } =
    useUpdateIdentityMutation(
      (identity) => {
        pushNotification({
          title: t("toastr.success.saveWhat", {
            what: identity.name,
            type: t("terms.credential"),
          }),
          variant: "success",
        });
      },

      (error) => notifyError(getAxiosErrorMessage(error))
    );
  const { mutateAsync: updateIdentityAsync } = useUpdateIdentityMutation();

  const isSaving = isCreating || isUpdating;

  const onSubmit = async ({ kind, ...formValues }: IdentityFormValues) => {
    const payload: New<Identity> = {
      // A proposed kind is sent as it is, for a Hub that defines it.
      kind: kind as IdentityKind,
      default: formValues.default,
      name: formValues.name.trim(),
      description: formValues.description.trim(),

      // always empty the data fields in case the kind changed
      key: "",
      settings: "",
      user: "",
      password: "",
    };

    if (kind === "proxy") {
      Object.assign(payload, {
        user: formValues.user.trim(),
        password: formValues.password.trim(),
      });
    }

    if (kind === "maven") {
      Object.assign(payload, {
        settings: formValues.settings.trim(),
      });
    }

    if (kind === "source" && formValues.userCredentials === "source") {
      Object.assign(payload, {
        key: formValues.key,
        password: formValues.password.trim(),
      });
    }

    if (kind === "source" && formValues.userCredentials === "userpass") {
      Object.assign(payload, {
        user: formValues.user.trim(),
        password: formValues.password.trim(),
      });
    }

    if (kind === "basic-auth") {
      Object.assign(payload, {
        user: formValues.user.trim(),
        password: formValues.password.trim(),
      });
    }

    if (kind === "bearer") {
      Object.assign(payload, {
        key: formValues.key.trim(),
      });
    }

    if (kind === GCP_SERVICE_ACCOUNT_KIND) {
      Object.assign(payload, {
        key: formValues.key.trim(),
      });
    }

    if (kind === AWS_ACCESS_KEY_KIND) {
      Object.assign(payload, {
        user: formValues.user.trim(),
        password: formValues.password.trim(),
      });
    }

    try {
      // Unset the existing default if necessary
      const existingDefault = defaultIdentities?.[kind as IdentityKind];
      if (
        payload.default &&
        existingDefault &&
        (!identity || existingDefault.id !== identity.id)
      ) {
        await updateIdentityAsync({ ...existingDefault, default: false });
      }

      // Update/Create!
      if (identity) {
        updateIdentity({ id: identity.id, ...payload }, { onSuccess: onClose });
      } else {
        createIdentity(payload, { onSuccess: onClose });
      }
    } catch (e) {
      notifyError(getAxiosErrorMessage(e as AxiosError));
    }
  };

  const { identities } = useFetchIdentities();

  const validationSchema: yup.SchemaOf<IdentityFormValues> = yup
    .object()
    .shape({
      name: yup
        .string()
        .trim()
        .required(t("validation.required"))
        .min(3, t("validation.minLength", { length: 3 }))
        .max(120, t("validation.maxLength", { length: 120 }))
        .test(
          "Duplicate name",
          "An identity with this name already exists. Use a different name.",
          (value) =>
            duplicateNameCheck(identities, identity || null, value || "")
        ),
      description: yup
        .string()
        .trim()
        .defined()
        .max(250, t("validation.maxLength", { length: 250 })),
      kind: yup
        .mixed<FormKind>()
        .oneOf([
          ...IdentityKinds,
          ...(isAgenticEnabled && capabilities.providers
            ? PROPOSED_IDENTITY_KINDS
            : []),
        ])
        .required(),
      default: yup.bool().defined(),

      userCredentials: yup.mixed<UserCredentials>().when("kind", {
        is: (kind: IdentityKind) => kind === "source",
        then: (schema) => schema.required().oneOf(["userpass", "source"]),
      }),

      settings: yup
        .string()
        .defined()
        .when("kind", {
          is: (kind: IdentityKind) => kind === "maven",
          then: (schema) =>
            schema
              .required()
              .validMavenSettingsXml(
                (value?: string) => value === identity?.settings
              ),
        }),
      settingsFilename: yup.string().defined(),

      user: yup
        .string()
        .defined()
        .trim()
        .when("kind", {
          is: (kind: IdentityKind) => kind === "proxy",
          then: (schema) =>
            schema
              .required(t("validation.required"))
              .min(3, t("validation.minLength", { length: 3 }))
              .max(120, t("validation.maxLength", { length: 120 })),
        })
        .when("kind", {
          is: (kind: IdentityKind) => kind === "basic-auth",
          then: (schema) =>
            schema
              .required(t("validation.required"))
              .min(3, t("validation.minLength", { length: 3 }))
              .max(120, t("validation.maxLength", { length: 120 })),
        })
        .when(["kind", "userCredentials"], {
          is: (kind: IdentityKind, userCredentials: UserCredentials) =>
            kind === "source" && userCredentials === "userpass",
          then: (schema) =>
            schema
              .required(t("validation.required"))
              .min(3, t("validation.minLength", { length: 3 }))
              .max(120, t("validation.maxLength", { length: 120 })),
        })
        .when("kind", {
          is: (kind: FormKind) => kind === AWS_ACCESS_KEY_KIND,
          then: (schema) =>
            schema
              .required(t("validation.required"))
              .max(120, t("validation.maxLength", { length: 120 })),
        }),
      password: yup
        .string()
        .defined()
        .trim()
        .when("kind", {
          is: (kind: IdentityKind) => kind === "proxy",
          then: (schema) =>
            schema
              .required(t("validation.required"))
              .min(3, t("validation.minLength", { length: 3 })),
        })
        .when("kind", {
          is: (kind: IdentityKind) => kind === "basic-auth",
          then: (schema) =>
            schema
              .required(t("validation.required"))
              .min(3, t("validation.minLength", { length: 3 })),
        })
        .when(["kind", "userCredentials"], {
          is: (kind: IdentityKind, userCredentials: UserCredentials) =>
            kind === "source" && userCredentials === "userpass",
          then: (schema) =>
            schema
              .required(t("validation.required"))
              .min(3, t("validation.minLength", { length: 3 })),
        })
        .when("kind", {
          is: (kind: FormKind) => kind === AWS_ACCESS_KEY_KIND,
          then: (schema) => schema.required(t("validation.required")),
        }),

      key: yup
        .string()
        .defined()
        .when(["kind", "userCredentials"], {
          is: (kind: IdentityKind, userCredentials: UserCredentials) =>
            kind === "source" && userCredentials === "source",
          // If we want to verify key contents before saving, add the yup test in the then function
          then: (schema) => schema.required(t("validation.required")),
        })
        .when("kind", {
          is: (kind: IdentityKind) => kind === "bearer",
          then: (schema) => schema.required(t("validation.required")),
        })
        .when("kind", {
          is: (kind: FormKind) => kind === GCP_SERVICE_ACCOUNT_KIND,
          then: (schema) => schema.required(t("validation.required")),
        }),
      keyFilename: yup.string().defined(),
    });

  const methods = useForm<IdentityFormValues>({
    defaultValues: {
      name: identity?.name || "",
      description: identity?.description || "",
      kind: identity?.kind,
      default: identity?.default ?? false,
      userCredentials: identity?.kind
        ? getUserCredentialsInitialValue({ ...identity })
        : undefined,
      settings: identity?.settings || "",
      settingsFilename: "",
      user: identity?.user || "",
      password: identity?.password || "",
      key: identity?.key || "",
      keyFilename: "",
    },
    resolver: yupResolver(validationSchema),
    mode: "all",
  });
  const {
    handleSubmit,
    formState: { isSubmitting, isValidating, isValid, isDirty },
    getValues,
    control,
    resetField,
  } = methods;

  const values = getValues();

  const clearIdentityDataFields = React.useCallback(() => {
    resetField("settings", { defaultValue: "" });
    resetField("settingsFilename", { defaultValue: "" });
    resetField("userCredentials", { defaultValue: undefined });
    resetField("user", { defaultValue: "" });
    resetField("password", { defaultValue: "" });
    resetField("key", { defaultValue: "" });
    resetField("keyFilename", { defaultValue: "" });
  }, [resetField]);

  return (
    <FormProvider {...methods}>
      <Form onSubmit={handleSubmit(onSubmit)}>
        <HookFormPFTextInput
          control={control}
          name="name"
          label="Name"
          fieldId="name"
          isRequired
        />
        <HookFormPFTextInput
          control={control}
          name="description"
          label="Description"
          fieldId="description"
        />

        <HookFormPFGroupController
          control={control}
          name="kind"
          label="Type"
          fieldId="type-select"
          isRequired
          renderInput={({ field: { value, onChange } }) => (
            <SimpleSelect
              toggleId="type-select-toggle"
              toggleAriaLabel="Type select dropdown toggle"
              ariaLabel="Type"
              value={value ?? undefined}
              options={kindFilterOptions}
              onSelect={(selection) => {
                onChange(selection);
                clearIdentityDataFields();
              }}
            />
          )}
        />

        {values?.kind === "source" && (
          <KindSourceForm
            identity={identity}
            defaultIdentities={defaultIdentities}
          />
        )}

        {values?.kind === "maven" && (
          <KindMavenSettingsFileForm
            identity={identity}
            defaultIdentities={defaultIdentities}
          />
        )}

        {values?.kind === "proxy" && (
          <KindSimpleUsernamePasswordForm
            identity={identity}
            usernameLabel="Username"
            passwordLabel="Password"
            passwordRequired={false}
          />
        )}

        {values?.kind === "basic-auth" && (
          <KindSimpleUsernamePasswordForm
            identity={identity}
            usernameLabel="Jira username or email"
            passwordLabel="Token"
          />
        )}

        {values?.kind === "bearer" && (
          <KindBearerTokenForm identity={identity} />
        )}

        {values?.kind === GCP_SERVICE_ACCOUNT_KIND && (
          <KindKeyFileForm
            identity={identity}
            label={t("agentic.provider.credentialFields.serviceAccountKey")}
          />
        )}

        {values?.kind === AWS_ACCESS_KEY_KIND && (
          <KindSimpleUsernamePasswordForm
            identity={identity}
            usernameLabel={t("agentic.provider.credentialFields.accessKeyId")}
            passwordLabel={t(
              "agentic.provider.credentialFields.secretAccessKey"
            )}
          />
        )}

        <ActionGroup>
          <Button
            type="submit"
            aria-label="submit"
            id="submit"
            variant={ButtonVariant.primary}
            isDisabled={
              !isValid || isSubmitting || isValidating || isSaving || !isDirty
            }
          >
            {!identity ? "Create" : "Save"}
          </Button>
          <Button
            type="button"
            id="cancel"
            aria-label="cancel"
            variant={ButtonVariant.link}
            isDisabled={isSubmitting || isValidating}
            onClick={onClose}
          >
            Cancel
          </Button>
        </ActionGroup>
      </Form>
    </FormProvider>
  );
};
