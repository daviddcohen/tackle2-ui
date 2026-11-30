import * as React from "react";
import { AxiosError } from "axios";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Bullseye,
  Button,
  ButtonVariant,
  EmptyState,
  EmptyStateActions,
  EmptyStateBody,
  EmptyStateFooter,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Spinner,
} from "@patternfly/react-core";

import { isAgenticEnabled } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import { type Skill, attachedSkillIds } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { useFetchSkills } from "@app/queries/agentic";
import { agenticSkillsWriteScopes } from "@app/scopes";
import { getAxiosErrorMessage } from "@app/utils/utils";

import {
  MANAGE_SKILLS_INPUT_ID,
  MANAGE_SKILLS_SAVE_ID,
  ManageSkillsForm,
} from "./manage-skills-form";
import { useModalReturnFocus } from "./menu-return-focus";
import { useSaveAttachedSkills } from "./use-save-attached-skills";

const MODAL_ID = "manage-skills-modal";
const TITLE_ID = "manage-skills-modal-title";
const DESCRIPTION_ID = "manage-skills-modal-description";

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

/**
 * The id of the Manage skills button that edits `target` ("manage-skills-
 * archetype-1"): unique per group when one page shows several, and where
 * focus goes after a save when the element that opened the modal is gone.
 */
export const manageSkillsButtonId = (
  target: Pick<ManageSkillsTarget, "scope" | "id">
) => `manage-skills-${target.scope}-${target.id}`;

export interface ManageSkillsModalProps {
  /** The entity whose direct skills are edited; closed when null. */
  target: ManageSkillsTarget | null;
  onClose: () => void;
}

/**
 * Who may manage an entity's skills: the permission the skill form needs to
 * edit the same associations. Without the agentic API, or on a server that
 * keeps no skills on archetypes, target profiles and applications, there is
 * nothing to manage. Every placement uses it.
 */
export const useCanManageSkills = () => {
  const canWriteSkills = useHasSomeScopes(agenticSkillsWriteScopes);
  return isAgenticEnabled && capabilities.hubScopeSkills && canWriteSkills;
};

/**
 * Manage the skills attached to an archetype, a target profile
 * or an application. Saving replaces the whole set; the same associations
 * are edited from the skill form. Render it for users who can manage skills
 * (`useCanManageSkills`). On close, focus goes back to the element that
 * opened it (a menu's toggle, see `rowActionsFocusProps`), or, when that is
 * gone, to the target's Manage skills button (`manageSkillsButtonId`).
 */
export const ManageSkillsModal: React.FC<ManageSkillsModalProps> = ({
  target,
  onClose,
}) => {
  useModalReturnFocus(
    target != null,
    target != null ? manageSkillsButtonId(target) : null
  );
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
  const { skills, isLoading, isFetching, isSuccess, fetchError } =
    useFetchSkills();
  // The form starts from the set the server has now: cached skills may be
  // stale, and Save replaces the whole set. Later refetches do not reset it.
  const [hasFreshSkills, setHasFreshSkills] = React.useState(false);
  if (!hasFreshSkills && isSuccess && !isFetching) setHasFreshSkills(true);
  const isWaiting = isLoading || (!hasFreshSkills && isFetching);
  // A skill whose associations the server did not give makes the direct set
  // unknown, not empty: a save would drop associations it cannot see.
  const isDirectSetUnknown = skills.some(
    (skill) => skill.associations === undefined
  );

  // Profile names repeat across archetypes, so a profile is named with its
  // archetype.
  const name =
    target.scope === "targetProfile"
      ? t("agentic.skill.targetProfileOption", {
          profile: target.name,
          archetype: target.archetype.name,
        })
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
    // The picker was disabled while saving: keep focus inside the dialog,
    // on the button that retries.
    document.getElementById(MANAGE_SKILLS_SAVE_ID)?.focus();
  };
  const { save, isSaving } = useSaveAttachedSkills(target, onSuccess, onError);

  const closeButton = (
    <Button variant={ButtonVariant.secondary} onClick={onClose}>
      {t("actions.close")}
    </Button>
  );

  const errorState = (title: string) => (
    <>
      <ModalBody>
        <Alert component="h2" variant="danger" isInline isPlain title={title} />
      </ModalBody>
      <ModalFooter>{closeButton}</ModalFooter>
    </>
  );

  const isReady =
    !isWaiting && isSuccess && skills.length > 0 && !isDirectSetUnknown;
  // Once the form is up it stays with the skills it was given: a background
  // refetch that fails (or changes the list) must not throw away the
  // unsaved selection.
  const [formSkills, setFormSkills] = React.useState<Skill[] | null>(null);
  if (formSkills == null && isReady) setFormSkills(skills);
  let content: React.ReactNode;
  if (formSkills != null) {
    content = (
      <ManageSkillsForm
        target={target}
        skills={formSkills}
        initialSkillIds={attachedSkillIds(formSkills, target)}
        isSaving={isSaving}
        onSave={save}
        onClose={onClose}
      />
    );
  } else if (isWaiting) {
    content = (
      <>
        <ModalBody>
          <Bullseye>
            <Spinner size="lg" aria-valuetext={t("terms.loading")} />
          </Bullseye>
        </ModalBody>
        <ModalFooter>
          <Button variant={ButtonVariant.primary} isDisabled>
            {t("actions.save")}
          </Button>
          <Button variant={ButtonVariant.link} onClick={onClose}>
            {t("actions.cancel")}
          </Button>
        </ModalFooter>
      </>
    );
  } else if (!isSuccess && fetchError != null) {
    content = errorState(t("agentic.skill.manageSkills.loadFailed"));
  } else if (isDirectSetUnknown) {
    content = errorState(t("agentic.skill.manageSkills.unavailable"));
  } else if (skills.length === 0) {
    content = (
      <>
        <ModalBody>
          <EmptyState variant="xs">
            <EmptyStateBody>
              {t("agentic.skill.manageSkills.empty")}
            </EmptyStateBody>
            <EmptyStateFooter>
              <EmptyStateActions>
                <Button
                  variant={ButtonVariant.link}
                  component={SkillsLink}
                  onClick={onClose}
                >
                  {t("agentic.skill.manageSkills.goToSkills")}
                </Button>
              </EmptyStateActions>
            </EmptyStateFooter>
          </EmptyState>
        </ModalBody>
        <ModalFooter>{closeButton}</ModalFooter>
      </>
    );
  }

  return (
    <Modal
      id={MODAL_ID}
      variant="medium"
      isOpen
      onClose={() => {
        if (!isSaving) onClose();
      }}
      aria-labelledby={TITLE_ID}
      aria-describedby={DESCRIPTION_ID}
      // Other states keep the default: their first tabbable element.
      elementToFocus={
        formSkills != null ? `#${MANAGE_SKILLS_INPUT_ID}` : undefined
      }
    >
      <ModalHeader
        title={t("agentic.skill.manageSkills.titleFor", { name })}
        // The scope sentence the attached lists show for this owner.
        description={t(`agentic.skill.scopeSentence.${target.scope}`)}
        labelId={TITLE_ID}
        descriptorId={DESCRIPTION_ID}
      />
      {content}
    </Modal>
  );
};
