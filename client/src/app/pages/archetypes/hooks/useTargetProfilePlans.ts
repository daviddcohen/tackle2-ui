import * as React from "react";

import { isAgenticEnabled } from "@app/Constants";
import type { MigrationPlan } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { useFetchMigrationPlans } from "@app/queries/agentic";
import { agenticWorkflowsReadScopes } from "@app/scopes";
import { universalComparator } from "@app/utils/utils";

/**
 * Whether the migration plans of target profiles can be shown: the agentic
 * API is on, the server's plans record their target profiles
 * (`targetProfilePlans`), and the user may read plans.
 */
export const useCanShowTargetProfilePlans = () => {
  const canReadPlans = useHasSomeScopes(agenticWorkflowsReadScopes);
  return isAgenticEnabled && capabilities.targetProfilePlans && canReadPlans;
};

/**
 * The one source for the migration plan each target profile of an archetype
 * uses, shared by the drawer Target profiles tab and the target profiles
 * page so the two never disagree: the plan whose `migrationPaths` lists the
 * profile. Any plan can be assigned to any target profile: profiles of
 * several archetypes can share one.
 *
 * Without the agentic API, on a server whose plans do not record their
 * target profiles (`targetProfilePlans`), or for a user who may not read
 * plans, there is no plans query and every profile's plan is unavailable
 * (`isUnavailable`): never read that as "Not assigned", nor as a failed
 * query. Plans come sorted by name, for the Assign migration plan select.
 */
export const useTargetProfilePlans = (archetypeId: number | undefined) => {
  const isUnavailable = !useCanShowTargetProfilePlans();
  const {
    migrationPlans: plans,
    isLoading,
    isSuccess,
    fetchError,
  } = useFetchMigrationPlans({
    enabled: !isUnavailable && archetypeId != null,
  });
  const migrationPlans = React.useMemo(
    () => [...plans].sort((a, b) => universalComparator(a.name, b.name)),
    [plans]
  );

  const getAssignedPlan = React.useCallback(
    (profileId: number): MigrationPlan | undefined =>
      migrationPlans.find((plan) =>
        (plan.migrationPaths ?? []).some(
          ({ targetProfile }) => targetProfile.id === profileId
        )
      ),
    [migrationPlans]
  );

  return {
    getAssignedPlan,
    migrationPlans,
    isLoading,
    isSuccess,
    isError: fetchError != null,
    isUnavailable,
  };
};
