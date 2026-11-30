import * as React from "react";
import { useTranslation } from "react-i18next";

import {
  ManageSkillsModal,
  ManageSkillsTarget,
  useCanManageSkills,
} from "@app/pages/agentic/components/manage-skills-modal";
import { openModalAfterMenuClose } from "@app/utils/utils";

import { ApplicationAction } from "../../application-actions/use-application-actions";
import { DecoratedApplication } from "../../useDecoratedApplications";

/**
 * Manage skills for an application: the menu action both application menus
 * add after Manage credentials, an opener for other triggers, and the modal
 * to render once. Nothing is offered without the agentic API or the skill
 * write scope.
 */
export const useManageApplicationSkills = () => {
  const { t } = useTranslation();
  const canManageSkills = useCanManageSkills();
  const [target, setTarget] = React.useState<ManageSkillsTarget | null>(null);

  const open = (application: DecoratedApplication) =>
    setTarget({
      scope: "application",
      id: application.id,
      name: application.name,
      archetypes: application.archetypes,
    });

  return {
    canManageSkills,
    open,
    action: (application: DecoratedApplication): ApplicationAction | false =>
      canManageSkills && {
        title: t("agentic.skill.manageSkills.title"),
        itemKey: "manageSkills",
        onClick: () => openModalAfterMenuClose(() => open(application)),
      },
    modal: canManageSkills && (
      <ManageSkillsModal target={target} onClose={() => setTarget(null)} />
    ),
  };
};
