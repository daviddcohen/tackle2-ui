import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { AlertActionLink } from "@patternfly/react-core";

import { isAgenticEnabled } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import type { Skill } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { OptionsModal } from "@app/components/options-modal";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { targetProfileName } from "@app/pages/agentic/plans/components/target-profiles";
import { useFetchSkills } from "@app/queries/agentic";
import { agenticSkillsWriteScopes } from "@app/scopes";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { MANAGE_SKILLS_INPUT_ID, ManageSkillsForm } from "./manage-skills-form";
import { useSaveAttachedSkills } from "./use-save-attached-skills";

/** The owner whose attached skills are edited. */
export type ManageSkillsTarget =
  | { scope: "archetype"; id: number; name: string }
  | {
      scope: "targetProfile";
      id: number;
      name: string;
      archetype: { id: number; name: string };
    }
  | {
      scope: "application";
      id: number;
      name: string;
      /** The application's archetypes: their skills reach it already. */
      archetypes?: { id: number; name: string }[];
    };

export interface ManageSkillsModalProps {
  /** Closed when null. */
  target: ManageSkillsTarget | null;
  onClose: () => void;
}

export const useCanManageSkills = () => {
  const canWriteSkills = useHasSomeScopes(agenticSkillsWriteScopes);
  return isAgenticEnabled && capabilities.hubScopeSkills && canWriteSkills;
};

export const ManageSkillsModal: React.FC<ManageSkillsModalProps> = ({
  target,
  onClose,
}) => {
  // Mounted only while open, so every opening starts from the server data.
  return target ? (
    <ManageSkillsDialog
      key={`${target.scope}-${target.id}`}
      target={target}
      onClose={onClose}
    />
  ) : null;
};

const ManageSkillsDialog: React.FC<{
  target: ManageSkillsTarget;
  onClose: () => void;
}> = ({ target, onClose }) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const SkillsLink = useLinkComponent(DevPaths.skills);
  const submitRef = React.useRef<HTMLButtonElement>(null);
  const { skills, isFetching, isSuccess, fetchError } = useFetchSkills();
  // Save replaces the whole set, so the form starts from a fresh read.
  const [hasFreshSkills, setHasFreshSkills] = React.useState(false);
  if (!hasFreshSkills && isSuccess && !isFetching) setHasFreshSkills(true);
  // Saving over a set that was not read would drop what it holds.
  const isDirectSetUnknown = skills.some(
    (skill) => skill.associations === undefined
  );

  // Profile names repeat across archetypes, and the toast can outlive the page.
  const name =
    target.scope === "targetProfile"
      ? targetProfileName(t, target, target.archetype)
      : target.name;
  const onSuccess = () => {
    pushNotification({
      title: t("agentic.skill.manageSkills.saved", { name }),
      variant: "success",
    });
    onClose();
  };
  const onError = (error: AxiosError) => {
    pushNotification({
      title: t("agentic.skill.manageSkills.saveFailed", { name }),
      message: getAxiosErrorMessage(error),
      variant: "danger",
    });
    // The picker was disabled while saving and lost the focus.
    submitRef.current?.focus();
  };
  const { save, isSaving } = useSaveAttachedSkills(target, onSuccess, onError);

  // A background refetch must not throw away the unsaved selection.
  const [formSkills, setFormSkills] = React.useState<Skill[] | null>(null);
  if (
    formSkills == null &&
    hasFreshSkills &&
    isSuccess &&
    skills.length > 0 &&
    !isDirectSetUnknown
  ) {
    setFormSkills(skills);
  }

  return (
    <OptionsModal
      id="manage-skills-modal"
      title={t("agentic.skill.manageSkills.titleFor", { name: target.name })}
      variant="medium"
      elementToFocus={`#${MANAGE_SKILLS_INPUT_ID}`}
      isSaving={isSaving}
      isLoading={!hasFreshSkills && (isFetching || fetchError == null)}
      isError={fetchError != null || isDirectSetUnknown}
      errorTitle={
        fetchError != null
          ? t("agentic.skill.manageSkills.loadFailed")
          : t("agentic.skill.manageSkills.unavailable")
      }
      emptyTitle={t("agentic.skill.emptyTitle")}
      emptyAction={
        <AlertActionLink component={SkillsLink} onClick={onClose}>
          {t("agentic.skill.manageSkills.goToSkills")}
        </AlertActionLink>
      }
      onClose={onClose}
    >
      {formSkills != null && (
        <ManageSkillsForm
          target={target}
          skills={formSkills}
          submitRef={submitRef}
          isSaving={isSaving}
          onSave={save}
          onClose={onClose}
        />
      )}
    </OptionsModal>
  );
};
