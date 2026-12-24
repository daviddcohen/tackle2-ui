import type { TFunction } from "i18next";
import { IAction } from "@patternfly/react-table";

import type { TargetProfile } from "@app/api/models";
import {
  deleteActionProps,
  disabledActionProps,
} from "@app/components/action-props";

export type TargetProfileRowAction =
  | "rename"
  | "generators"
  | "analysisProfile"
  | "migrationPlan"
  | "skills"
  | "delete";

export const CREATE_BUTTON_ID = "create-target-profile";
export const EMPTY_STATE_CREATE_BUTTON_ID = "create-target-profile-empty-state";

interface TargetProfileRowActionsOptions {
  t: TFunction;
  profile: TargetProfile;
  canWriteProfiles: boolean;
  canAssignPlans: boolean;
  canManageSkills: boolean;
  hasPlan: boolean;
  isPlansError: boolean;
  open: (action: TargetProfileRowAction, profile: TargetProfile) => void;
}

export const targetProfileRowActions = ({
  t,
  profile,
  canWriteProfiles,
  canAssignPlans,
  canManageSkills,
  hasPlan,
  isPlansError,
  open,
}: TargetProfileRowActionsOptions): IAction[] => {
  const itemId = `target-profiles-table-row-${profile.id}`;
  return [
    ...(canWriteProfiles
      ? [
          {
            title: t("actions.rename"),
            onClick: () => open("rename", profile),
          },
          {
            title: t("actions.manageGenerators"),
            onClick: () => open("generators", profile),
          },
          {
            title:
              profile.analysisProfile != null
                ? t("actions.changeAnalysisProfile")
                : t("actions.assignAnalysisProfile"),
            onClick: () => open("analysisProfile", profile),
          },
        ]
      : []),
    ...(canAssignPlans
      ? [
          {
            title: hasPlan
              ? t("agentic.archetype.changePlan")
              : t("agentic.archetype.assignPlan"),
            onClick: () => open("migrationPlan", profile),
            ...disabledActionProps(
              isPlansError ? t("agentic.archetype.plansNotLoaded") : undefined,
              "left",
              `${itemId}-assign-plan`
            ),
          },
        ]
      : []),
    ...(canManageSkills
      ? [
          {
            title: t("agentic.skill.manageSkills.title"),
            onClick: () => open("skills", profile),
          },
        ]
      : []),
    ...(canWriteProfiles
      ? [
          { isSeparator: true },
          {
            title: t("actions.delete"),
            onClick: () => open("delete", profile),
            // The confirmation has to name the plan that loses the profile.
            ...deleteActionProps(
              isPlansError ? t("agentic.common.usageUnchecked") : undefined,
              `${itemId}-delete`
            ),
          },
        ]
      : []),
  ];
};
