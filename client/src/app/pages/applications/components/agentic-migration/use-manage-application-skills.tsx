import * as React from "react";
import { useTranslation } from "react-i18next";

import {
  ManageSkillsModal,
  ManageSkillsTarget,
  useCanManageSkills,
} from "@app/pages/agentic/components/manage-skills-modal";

import { ApplicationAction } from "../../application-actions/use-application-actions";
import { DecoratedApplication } from "../../useDecoratedApplications";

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
    isOpen: target != null,
    action: (application: DecoratedApplication): ApplicationAction | false =>
      canManageSkills && {
        title: t("agentic.skill.manageSkills.title"),
        itemKey: "manageSkills",
        onClick: () => open(application),
      },
    modal: canManageSkills && (
      <ManageSkillsModal target={target} onClose={() => setTarget(null)} />
    ),
  };
};
