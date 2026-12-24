import * as React from "react";

import { isAgenticEnabled } from "@app/Constants";
import type { MigrationPlan } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { useFetchMigrationPlans } from "@app/queries/agentic";
import { agenticWorkflowsReadScopes } from "@app/scopes";
import { universalComparator } from "@app/utils/utils";

/**
 * The migration plans, and which of them each target profile uses. Nothing is
 * read when the plans cannot be shown.
 */
export const useTargetProfilePlans = () => {
  const canReadPlans = useHasSomeScopes(agenticWorkflowsReadScopes);
  const canShow =
    isAgenticEnabled && capabilities.targetProfilePlans && canReadPlans;
  const {
    migrationPlans: plans,
    isLoading,
    fetchError,
    refetch,
  } = useFetchMigrationPlans({ enabled: canShow });
  const migrationPlans = React.useMemo(
    () => [...plans].sort((a, b) => universalComparator(a.name, b.name)),
    [plans]
  );

  const getAssignedPlan = React.useCallback(
    (profileId: number): MigrationPlan | undefined =>
      migrationPlans.find((plan) =>
        plan.migrationPaths?.some(
          ({ targetProfile }) => targetProfile.id === profileId
        )
      ),
    [migrationPlans]
  );

  // The plans can be read while the target profiles that use them cannot.
  const isAssignmentUnknown = plans.some(
    ({ migrationPaths }) => migrationPaths == null
  );

  return {
    canShow,
    getAssignedPlan,
    migrationPlans,
    isLoading,
    isError:
      canShow &&
      (isAssignmentUnknown || (fetchError != null && plans.length === 0)),
    refetch,
  };
};
