import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import { IAction, Td, Th } from "@patternfly/react-table";

import { isAgenticEnabled } from "@app/Constants";
import { attachedSkillsFor } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import type { Archetype, TargetProfile } from "@app/api/models";
import { useHasSomeScopes } from "@app/auth";
import { disabledActionProps } from "@app/components/action-props";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { AttachedSkillLabels } from "@app/pages/agentic/components/attached-skill-labels";
import {
  ManageSkillsModal,
  ManageSkillsTarget,
  useCanManageSkills,
} from "@app/pages/agentic/components/manage-skills-modal";
import { useModalReturnFocus } from "@app/pages/agentic/components/menu-return-focus";
import { useFetchSkills } from "@app/queries/agentic";
import { archetypesWriteScopes } from "@app/scopes";

import { AssignMigrationPlanModal } from "../components/assign-migration-plan-modal";
import { AssignedMigrationPlan } from "../components/assigned-migration-plan";
import {
  useCanShowTargetProfilePlans,
  useTargetProfilePlans,
} from "../hooks/useTargetProfilePlans";

import { CREATE_BUTTON_ID } from "./target-profile-row-actions";

export interface AgenticTargetProfilesOptions {
  archetype: Archetype | undefined;
  /** From the URL, so plans load with the archetype. */
  archetypeId: number | undefined;
  linkTo: (pathname: string) => LinkTarget;
}

/**
 * What the agentic API adds to an archetype's target profiles page: the
 * Migration plan and Skills columns, their row actions and modals, the
 * delete consequences they cause, and the copy that mentions plans. Without
 * the agentic API it adds nothing, and the page is the archetype's own.
 *
 * On a server that does not record a profile's plan (`targetProfilePlans`),
 * and for a user who may not read plans, the Migration plan column, the
 * plan actions and the copy that mentions plans are left out; on a server that keeps no skills on target
 * profiles (`hubScopeSkills`) the Skills column and Manage skills are.
 * Neither column reads "Unavailable" in every row.
 */
export const useAgenticTargetProfiles = ({
  archetype,
  archetypeId,
  linkTo,
}: AgenticTargetProfilesOptions) => {
  const { t } = useTranslation();
  // Plans, and the copy that mentions them, only for a user who may read
  // plans on a server that records a profile's plan.
  const hasPlans = useCanShowTargetProfilePlans();
  const hasSkills = isAgenticEnabled && capabilities.hubScopeSkills;
  // Assigning writes the target profile, a part of the archetype, so it takes
  // the archetype write scope, and plan read to list the plans. Writing plans
  // themselves is not needed.
  const canWriteArchetype = useHasSomeScopes(archetypesWriteScopes);
  const canAssignPlans = canWriteArchetype && hasPlans;
  const canManageSkills = useCanManageSkills();

  const plans = useTargetProfilePlans(archetypeId);
  const {
    skills,
    isLoading: isSkillsLoading,
    fetchError: skillsError,
  } = useFetchSkills({ enabled: hasSkills });
  const isPlansError = hasPlans && plans.isError;
  const isSkillsError = hasSkills && skillsError != null;
  const profileSkills = (profile: TargetProfile) =>
    attachedSkillsFor(skills, "targetProfile", profile.id);

  const [planProfile, setPlanProfile] = React.useState<TargetProfile | null>(
    null
  );
  // Back to the row's kebab, or to Create once the row is gone (as the page's
  // own row modals do).
  useModalReturnFocus(planProfile != null, CREATE_BUTTON_ID);
  // ManageSkillsModal returns focus to the kebab itself.
  const [skillsTarget, setSkillsTarget] =
    React.useState<ManageSkillsTarget | null>(null);

  if (!isAgenticEnabled) return null;

  const rowActions = (profile: TargetProfile): IAction[] => [
    ...(canAssignPlans
      ? [
          {
            title: plans.getAssignedPlan(profile.id)
              ? t("agentic.archetype.changePlan")
              : t("agentic.archetype.assignPlan"),
            onClick: () => setPlanProfile(profile),
            ...disabledActionProps(
              isPlansError ? t("agentic.archetype.plansNotLoaded") : undefined,
              "left",
              `target-profiles-table-row-${profile.id}-assign-plan`
            ),
          },
        ]
      : []),
    ...(canManageSkills && archetype
      ? [
          {
            title: t("agentic.skill.manageSkills.title"),
            // When skills cannot be read, the modal says so.
            onClick: () =>
              setSkillsTarget({
                scope: "targetProfile",
                id: profile.id,
                name: profile.name,
                archetype: { id: archetype.id, name: archetype.name },
              }),
          },
        ]
      : []),
  ];

  // The delete confirm: the skills consequence and the plan consequence,
  // each only when it applies. Undefined when neither does.
  const deleteMessage = (profile: TargetProfile) => {
    const count = hasSkills ? profileSkills(profile).length : 0;
    const plan = hasPlans ? plans.getAssignedPlan(profile.id) : undefined;
    const values = {
      profile: profile.name,
      count,
      archetype: archetype?.name,
      plan: plan?.name,
    };
    if (plan != null && archetype != null)
      return count > 0
        ? t("agentic.archetype.deleteBodyWithSkillsAndPlan", values)
        : t("agentic.archetype.deleteBodyWithPlan", values);
    return count > 0
      ? t("agentic.archetype.deleteBodyWithSkills", values)
      : undefined;
  };

  return {
    /** The page description, which says a plan is assigned to each profile. */
    description: hasPlans
      ? t("agentic.archetype.targetProfilesDescription")
      : undefined,
    /** The empty state for those who can create, with the plan step. */
    emptyCreateDescription: hasPlans
      ? t("agentic.archetype.noTargetProfilesBody")
      : undefined,
    /** The Create target profile form's description. */
    formDescription: hasPlans
      ? t("agentic.archetype.targetProfileFormDescription")
      : undefined,
    alert: (isPlansError || isSkillsError) && (
      <Alert
        component="h2"
        variant="warning"
        isInline
        className={spacing.mbMd}
        title={t("agentic.archetype.agenticDataUnavailableTitle")}
      >
        {t("agentic.archetype.agenticDataUnavailableBody")}
      </Alert>
    ),
    isLoading: plans.isLoading || isSkillsLoading,
    columnCount: (hasPlans ? 1 : 0) + (hasSkills ? 1 : 0),
    headerCells: (
      <>
        {hasPlans && <Th>{t("agentic.entity.migrationPlan")}</Th>}
        {hasSkills && (
          <Th
            info={{
              popover: t("agentic.skill.scopeSentence.targetProfile"),
              ariaLabel: t("agentic.archetype.profileSkillsHelpLabel"),
              popoverProps: { headerContent: t("agentic.archetype.skills") },
            }}
          >
            {t("agentic.archetype.skills")}
          </Th>
        )}
      </>
    ),
    rowCells: (profile: TargetProfile) => (
      <>
        {hasPlans && (
          <Td dataLabel={t("agentic.entity.migrationPlan")}>
            <AssignedMigrationPlan
              plan={plans.getAssignedPlan(profile.id)}
              isError={isPlansError}
              linkTo={linkTo}
            />
          </Td>
        )}
        {hasSkills && (
          <Td dataLabel={t("agentic.archetype.skills")}>
            <AttachedSkillLabels
              attached={profileSkills(profile)}
              aria-label={t("agentic.skill.skillsOf", { name: profile.name })}
              isError={isSkillsError}
              linkTo={linkTo}
            />
          </Td>
        )}
      </>
    ),
    hasRowActions: canAssignPlans || canManageSkills,
    rowActions,
    // Without the plans or skills query the confirm could not say which plan
    // or skills stop applying. A plan does not block Delete: the reference
    // lives on the profile, so it goes with it (the confirm says so). A user
    // who may not read plans deletes as any archetype writer does, and the
    // confirm names no plan.
    deleteBlocker:
      isPlansError || isSkillsError
        ? t("agentic.common.usageUnchecked")
        : undefined,
    deleteMessage,
    modals: archetype && (
      <>
        {planProfile && (
          <AssignMigrationPlanModal
            key={planProfile.id}
            archetype={archetype}
            profile={planProfile}
            assignedPlan={plans.getAssignedPlan(planProfile.id)}
            plans={plans.migrationPlans}
            isPlansError={isPlansError}
            linkTo={linkTo}
            onClose={() => setPlanProfile(null)}
          />
        )}
        {canManageSkills && (
          <ManageSkillsModal
            target={skillsTarget}
            onClose={() => setSkillsTarget(null)}
          />
        )}
      </>
    ),
  };
};
