import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, Skeleton } from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { Skill } from "@app/agentic";
import { FormModal } from "@app/pages/agentic/components/form-modal";
import {
  useFetchAgentSkillUses,
  useFetchSkillCollections,
} from "@app/queries/agentic";

import {
  countAgentsUsingSkill,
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
 * collections it is in. The agents are every Agent that names the skill
 * (the unfiltered read the delete checks use), those the Agents list leaves
 * out too. Undefined for a skill used nowhere; `isLoading` while the
 * collections or the agents load; a usage-unchecked warning when they or
 * the attachments could not be read, so that unknown usage never reads as
 * "not used".
 */
const useEditWarning = (
  skill: Skill
): { warning?: string; isLoading: boolean } => {
  const { t } = useTranslation();
  const attachmentParts = useSkillAttachmentParts();
  const {
    skillCollections,
    isLoading: isLoadingCollections,
    fetchError: collectionsError,
  } = useFetchSkillCollections();
  const { agentSkillUses, isLoading: isLoadingAgentUses } =
    useFetchAgentSkillUses();
  const isLoading = isLoadingCollections || isLoadingAgentUses;
  const warning = (): string | undefined => {
    if (
      skill.associations == null ||
      collectionsError != null ||
      agentSkillUses == null
    ) {
      return t("agentic.skill.editUsageUnchecked");
    }
    const attachments = attachmentParts(
      skill.associations,
      countAgentsUsingSkill(skill.id, agentSkillUses)
    );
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

/** An edit's consequence: a skeleton while its usage loads. */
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
}) => {
  const { t } = useTranslation();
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
        notice={skill != null && <EditNotice skill={skill} />}
      />
    </FormModal>
  );
};
