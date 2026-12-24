import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { AlertActionLink, Form, ModalBody } from "@patternfly/react-core";

import { AdminPaths } from "@app/Paths";
import type { Archetype, Ref, TargetProfile } from "@app/api/models";
import { useHasSomeScopes } from "@app/auth";
import { adminViewScopes } from "@app/auth/roles-to-scopes";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { FormModalFooter } from "@app/components/form-modal-footer";
import { OptionsModal } from "@app/components/options-modal";
import { useFocusOnMount } from "@app/hooks/useFocusOnMount";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { useFetchGenerators } from "@app/queries/generators";
import { refsToItems, toRefs } from "@app/utils/model-utils";
import { isSameSet } from "@app/utils/utils";

import { useTargetProfileMutation } from "../hooks/useArchetypeMutations";

import {
  GENERATORS_FIELD_ID,
  TargetProfileFormValues,
  TargetProfileGeneratorsField,
} from "./target-profile-fields";

const FORM_ID = "manage-generators-form";
const FIRST_FIELD = `#${GENERATORS_FIELD_ID} input`;

export interface ManageGeneratorsModalProps {
  archetype: Archetype;
  profile: TargetProfile;
  onClose: () => void;
}

export const ManageGeneratorsModal: React.FC<ManageGeneratorsModalProps> = ({
  archetype,
  profile,
  onClose,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  // Only administrators can open the Generators page.
  const canOpenGenerators = useHasSomeScopes(adminViewScopes);
  const GeneratorsLink = useLinkComponent(
    canOpenGenerators ? AdminPaths.assetGenerators : undefined
  );
  const { generators, isLoading, fetchError } = useFetchGenerators();
  // A generator that was deleted meanwhile stays in the list, so saving does
  // not drop it by accident.
  const options = React.useMemo<Ref[]>(
    () => [
      ...generators,
      ...profile.generators.filter(
        (ref) => !generators.some(({ id }) => id === ref.id)
      ),
    ],
    [generators, profile.generators]
  );
  const { updateTargetProfile, isPending } = useTargetProfileMutation();
  const save = (chosen: Ref[]) =>
    updateTargetProfile(
      archetype,
      profile,
      { generators: toRefs(chosen) },
      {
        onSuccess: () => {
          pushNotification({
            title: t("toastr.success.generatorsUpdated", {
              profile: profile.name,
            }),
            variant: "success",
          });
          onClose();
        },
        onGone: onClose,
      }
    );

  // A failed refresh keeps the form open. With an empty list the form still
  // shows the profile's own generators, so they can be removed.
  const hasForm =
    generators.length > 0 ||
    (!isLoading && fetchError == null && options.length > 0);

  return (
    <OptionsModal
      id="manage-generators-modal"
      title={t("dialog.title.manageGeneratorsFor", { profile: profile.name })}
      variant="medium"
      elementToFocus={FIRST_FIELD}
      isSaving={isPending}
      isLoading={isLoading}
      isError={fetchError != null}
      errorTitle={t("message.generatorsLoadFailed")}
      emptyTitle={t("message.noGeneratorsTitle")}
      emptyAction={
        GeneratorsLink && (
          <AlertActionLink component={GeneratorsLink}>
            {t("actions.goToGenerators")}
          </AlertActionLink>
        )
      }
      onClose={onClose}
    >
      {hasForm && (
        <ManageGeneratorsForm
          profile={profile}
          generators={options}
          isSaving={isPending}
          onSave={save}
          onCancel={onClose}
        />
      )}
    </OptionsModal>
  );
};

const ManageGeneratorsForm: React.FC<{
  profile: TargetProfile;
  generators: Ref[];
  isSaving: boolean;
  onSave: (chosen: Ref[]) => void;
  onCancel: () => void;
}> = ({ profile, generators, isSaving, onSave, onCancel }) => {
  // Kept from the first render, so a refresh does not reset the selection.
  const [initial] = React.useState(() =>
    refsToItems(generators, profile.generators)
  );
  const { control, handleSubmit } = useForm<TargetProfileFormValues>({
    defaultValues: { generators: initial },
  });
  const chosen = useWatch({ control, name: "generators" });
  const isChanged = !isSameSet(
    chosen.map(({ id }) => String(id)),
    initial.map(({ id }) => String(id))
  );
  const focusFirstField = useFocusOnMount(FIRST_FIELD);

  return (
    <>
      <ModalBody>
        <Form
          ref={focusFirstField}
          id={FORM_ID}
          onSubmit={handleSubmit((values) => {
            if (isChanged && !isSaving) onSave(values.generators);
          })}
        >
          <TargetProfileGeneratorsField
            control={control}
            generators={generators}
          />
        </Form>
      </ModalBody>
      <FormModalFooter
        formId={FORM_ID}
        canSubmit={isChanged}
        isSaving={isSaving}
        onCancel={onCancel}
      />
    </>
  );
};
