import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { Skill } from "@app/agentic";
import { FormModal } from "@app/pages/agentic/components/form-modal";
import { useFetchSkillCollections } from "@app/queries/agentic";

import {
  getCollectionsContainingSkill,
  useSkillAttachmentParts,
} from "../skill-usage";

import { SkillForm } from "./skill-form";

export interface SkillModalProps {
  isOpen: boolean;
  /** Changes on every opening, so each one mounts a fresh form (`useFormModalState`). */
  formKey: React.Key;
  /** The skill to edit; create when null. */
  skill: Skill | null;
  onClose: () => void;
}

/**
 * What an edit changes: everything the skill is attached to and the
 * collections it is in, once both are known (the delete reason names the
 * same things).
 */
const useEditWarning = (skill: Skill | null): string | undefined => {
  const { t } = useTranslation();
  const attachmentParts = useSkillAttachmentParts();
  const {
    skillCollections,
    isLoading: isLoadingCollections,
    fetchError: collectionsError,
  } = useFetchSkillCollections();
  if (
    skill?.associations == null ||
    isLoadingCollections ||
    collectionsError != null
  ) {
    return undefined;
  }
  const attachments = attachmentParts(skill.associations);
  const collectionCount = getCollectionsContainingSkill(
    skill,
    skillCollections
  ).length;
  const collections = t("agentic.skill.collectionCount", {
    count: collectionCount,
  });
  if (attachments.length > 0 && collectionCount > 0) {
    return t("agentic.skill.editWarning.both", { attachments, collections });
  }
  if (attachments.length > 0) {
    return t("agentic.skill.editWarning.attachedOnly", { attachments });
  }
  if (collectionCount > 0) {
    return t("agentic.skill.editWarning.collectionsOnly", { collections });
  }
  return undefined;
};

/** Create or edit a skill, from the list and the skill page. */
export const SkillModal: React.FC<SkillModalProps> = ({
  isOpen,
  formKey,
  skill,
  onClose,
}) => {
  const { t } = useTranslation();
  const editWarning = useEditWarning(skill);
  // Escape and the close button wait for the save: the skill and its
  // memberships are two writes, and the second must not run out of sight.
  const [isSaving, setIsSaving] = React.useState(false);

  return (
    <FormModal
      id="skill-modal"
      isOpen={isOpen}
      formKey={formKey}
      title={skill ? t("agentic.skill.edit") : t("agentic.skill.create")}
      description={t("agentic.skill.formDescription")}
      onClose={() => {
        if (!isSaving) onClose();
      }}
    >
      <SkillForm
        skill={skill}
        onClose={onClose}
        onSavingChange={setIsSaving}
        notice={
          editWarning != null && (
            <Alert
              variant="warning"
              isInline
              isPlain
              // Below the modal title (h1) in the heading order.
              component="h2"
              title={editWarning}
              className={spacing.mbLg}
            />
          )
        }
      />
    </FormModal>
  );
};
