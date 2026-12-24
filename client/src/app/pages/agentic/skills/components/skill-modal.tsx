import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, Skeleton } from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { Skill } from "@app/agentic";
import { FormModal } from "@app/pages/agentic/components/form-modal";
import {
  useFetchAgentUses,
  useFetchSkillCollections,
} from "@app/queries/agentic";

import {
  attachedTypes,
  getCollectionsContainingSkill,
  ownerCounts,
} from "../skill-usage";

import { SkillFile, SkillForm } from "./skill-form";

export interface SkillModalProps {
  isOpen: boolean;
  /** Changes on every opening, so each one mounts a fresh form (`useFormModalState`). */
  formKey: React.Key;
  /** The skill to edit; create when null. */
  skill: Skill | null;
  onClose: () => void;
  /** After a create and all its attachments, with the new skill. */
  onCreated?: (skill: Skill) => void;
  /** Create from this file (Import skill file). */
  file?: SkillFile;
}

/** What an edit changes. Usage that could not be read never reads as "not used". */
const useEditWarning = (
  skill: Skill
): { warning?: string; isLoading: boolean } => {
  const { t } = useTranslation();
  const {
    skillCollections,
    isLoading: isLoadingCollections,
    fetchError: collectionsError,
  } = useFetchSkillCollections();
  const { agentUses, isLoading: isLoadingAgentUses } = useFetchAgentUses();
  const isLoading = isLoadingCollections || isLoadingAgentUses;
  const warning = (): string | undefined => {
    if (
      skill.associations == null ||
      collectionsError != null ||
      agentUses == null
    ) {
      return t("agentic.skill.editUsageUnchecked");
    }
    // The agents in `associations` can be older than this read of them.
    const attachments = ownerCounts(t, [
      ...attachedTypes(skill).filter((type) => type !== "agent"),
      ...agentUses
        .filter(({ skillIds }) => skillIds.includes(skill.id))
        .map(() => "agent" as const),
    ]);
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
  return { warning: isLoading ? undefined : warning(), isLoading };
};

const EditNotice: React.FC<{ skill: Skill }> = ({ skill }) => {
  const { t } = useTranslation();
  const { warning: editWarning, isLoading } = useEditWarning(skill);
  if (isLoading) {
    return (
      <Skeleton
        width="50%"
        className={spacing.mbLg}
        screenreaderText={t("terms.loading")}
      />
    );
  }
  if (editWarning == null) return null;
  return (
    <Alert
      variant="warning"
      isInline
      isPlain
      // Below the modal title (h1) in the heading order.
      component="h2"
      title={editWarning}
      className={spacing.mbLg}
    />
  );
};

/** Create or edit a skill, from the list and the skill page. */
export const SkillModal: React.FC<SkillModalProps> = ({
  isOpen,
  formKey,
  skill,
  onClose,
  onCreated,
  file,
}) => {
  const { t } = useTranslation();
  // Escape and the close button wait for the save, so a refusal shows on
  // its field.
  const [isSaving, setIsSaving] = React.useState(false);
  // The opening that created its skill and stays open to attach the rest.
  const [createdInPart, setCreatedInPart] = React.useState<React.Key>();
  const isEdit = skill != null || createdInPart === formKey;

  return (
    <FormModal
      id="skill-modal"
      isOpen={isOpen}
      formKey={formKey}
      title={isEdit ? t("agentic.skill.edit") : t("agentic.skill.create")}
      description={t("agentic.skill.formDescription")}
      onClose={() => {
        if (!isSaving) onClose();
      }}
    >
      <SkillForm
        skill={skill}
        onClose={onClose}
        onCreated={onCreated}
        onCreatedInPart={() => setCreatedInPart(formKey)}
        file={skill == null ? file : undefined}
        onSavingChange={setIsSaving}
        notice={skill != null && <EditNotice skill={skill} />}
      />
    </FormModal>
  );
};
