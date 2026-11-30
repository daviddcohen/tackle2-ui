import type { TFunction } from "i18next";
import { IAction } from "@patternfly/react-table";

import type { TargetProfile } from "@app/api/models";
import { deleteActionProps } from "@app/components/action-props";

/** The modals the page's own row actions open. */
export type TargetProfileRowAction =
  | "edit"
  | "generators"
  | "analysisProfile"
  | "delete";

export const CREATE_BUTTON_ID = "create-target-profile";
export const EMPTY_STATE_CREATE_BUTTON_ID = "create-target-profile-empty-state";

/**
 * The row's actions cell. A row kebab is found again by this id when a
 * re-render replaced it (`useReturnFocus`).
 */
export const rowActionsCellId = (profileId: number) =>
  `target-profile-${profileId}-actions`;

export interface TargetProfileRowActionsOptions {
  t: TFunction;
  profile: TargetProfile;
  canWriteProfiles: boolean;
  open: (action: TargetProfileRowAction, profile: TargetProfile) => void;
  /** Actions for the columns after the analysis profile, in their order. */
  extraActions?: IAction[];
  /** Why Delete is disabled, if it is. */
  deleteBlocker?: string;
}

/**
 * A target profile row's kebab, in the order of the columns: Rename, Manage
 * generators and the analysis profile (part of the archetype, like the
 * name), the actions of later columns, then Delete after a separator.
 */
export const targetProfileRowActions = ({
  t,
  profile,
  canWriteProfiles,
  open,
  extraActions = [],
  deleteBlocker,
}: TargetProfileRowActionsOptions): IAction[] => {
  const editActions: IAction[] = [
    ...(canWriteProfiles
      ? [
          {
            title: t("actions.rename"),
            onClick: () => open("edit", profile),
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
    ...extraActions,
  ];
  if (!canWriteProfiles) return editActions;
  return [
    ...editActions,
    ...(editActions.length > 0 ? [{ isSeparator: true }] : []),
    {
      title: t("actions.delete"),
      onClick: () => open("delete", profile),
      ...deleteActionProps(
        deleteBlocker,
        `target-profiles-table-row-${profile.id}-delete`
      ),
    },
  ];
};
