import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { AlertActionLink, Form, ModalBody } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import type { Archetype, Ref, TargetProfile } from "@app/api/models";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { FormModalFooter } from "@app/components/form-modal-footer";
import { OptionsModal } from "@app/components/options-modal";
import { useFocusOnMount } from "@app/hooks/useFocusOnMount";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { toRef } from "@app/utils/model-utils";

import { useAnalysisProfileOptions } from "../hooks/useAnalysisProfileOptions";
import { useTargetProfileMutation } from "../hooks/useArchetypeMutations";

import {
  ANALYSIS_PROFILE_FIELD_ID,
  TargetProfileAnalysisProfileField,
  TargetProfileFormValues,
} from "./target-profile-fields";

const FORM_ID = "assign-analysis-profile-form";
const FIRST_FIELD = `#${ANALYSIS_PROFILE_FIELD_ID}`;

export interface AssignAnalysisProfileModalProps {
  archetype: Archetype;
  profile: TargetProfile;
  onClose: () => void;
}

export const AssignAnalysisProfileModal: React.FC<
  AssignAnalysisProfileModalProps
> = ({ archetype, profile, onClose }) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const AnalysisProfilesLink = useLinkComponent(DevPaths.analysisProfiles);
  const {
    analysisProfiles,
    analysisProfileOptions,
    findProfileById,
    isFetching: isLoading,
    fetchError,
  } = useAnalysisProfileOptions();
  // A profile that was deleted meanwhile stays in the list, so saving does not
  // drop it by accident.
  const current = profile.analysisProfile;
  const missing =
    current != null && findProfileById(current.id) == null
      ? current
      : undefined;
  const options =
    missing != null
      ? [
          ...analysisProfileOptions,
          { value: String(missing.id), label: missing.name },
        ]
      : analysisProfileOptions;
  const findById = (id: number | undefined) =>
    findProfileById(id) ?? (id === missing?.id ? missing : undefined);
  const { updateTargetProfile, isPending } = useTargetProfileMutation();
  const save = (analysisProfile: Ref | null) =>
    updateTargetProfile(
      archetype,
      profile,
      { analysisProfile: toRef(analysisProfile ?? undefined) },
      {
        onSuccess: () => {
          pushNotification({
            title:
              analysisProfile != null
                ? t("toastr.success.analysisProfileAssigned", {
                    profile: profile.name,
                  })
                : t("toastr.success.analysisProfileRemoved", {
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
  // shows the current analysis profile, so it can be removed.
  const hasForm =
    analysisProfiles.length > 0 ||
    (!isLoading && fetchError == null && options.length > 0);

  return (
    <OptionsModal
      id="assign-analysis-profile-modal"
      title={
        current != null
          ? t("dialog.title.changeAnalysisProfileFor", {
              profile: profile.name,
            })
          : t("dialog.title.assignAnalysisProfileFor", {
              profile: profile.name,
            })
      }
      elementToFocus={FIRST_FIELD}
      isSaving={isPending}
      isLoading={isLoading}
      isError={fetchError != null}
      errorTitle={t("message.analysisProfilesLoadFailed")}
      emptyTitle={t("message.noAnalysisProfilesTitle")}
      emptyAction={
        <AlertActionLink component={AnalysisProfilesLink}>
          {t("actions.goToAnalysisProfiles")}
        </AlertActionLink>
      }
      onClose={onClose}
    >
      {hasForm && (
        <AssignAnalysisProfileForm
          profile={profile}
          options={options}
          findProfileById={findById}
          isSaving={isPending}
          onSave={save}
          onCancel={onClose}
        />
      )}
    </OptionsModal>
  );
};

const AssignAnalysisProfileForm: React.FC<{
  profile: TargetProfile;
  options: FilterSelectOptionProps[];
  findProfileById: (id: number | undefined) => Ref | undefined;
  isSaving: boolean;
  onSave: (analysisProfile: Ref | null) => void;
  onCancel: () => void;
}> = ({ profile, options, findProfileById, isSaving, onSave, onCancel }) => {
  const initialId = profile.analysisProfile?.id;
  const { control, handleSubmit } = useForm<TargetProfileFormValues>({
    defaultValues: {
      analysisProfile: findProfileById(initialId) ?? null,
    },
  });
  const selected = useWatch({ control, name: "analysisProfile" });
  const isChanged = selected?.id !== initialId;
  const focusFirstField = useFocusOnMount(FIRST_FIELD);

  return (
    <>
      <ModalBody>
        <Form
          ref={focusFirstField}
          id={FORM_ID}
          onSubmit={handleSubmit((values) => {
            if (isChanged && !isSaving) onSave(values.analysisProfile);
          })}
        >
          <TargetProfileAnalysisProfileField
            control={control}
            options={options}
            findProfileById={findProfileById}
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
