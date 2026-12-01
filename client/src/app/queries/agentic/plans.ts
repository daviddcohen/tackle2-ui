import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { EntityId, MigrationPlan } from "@app/agentic";
import {
  assignPlanToTargetProfile,
  createMigrationPlan,
  deleteMigrationPlan,
  getMigrationPlanById,
  getMigrationPlans,
  getPlanAgentUses,
  updateMigrationPlan,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { useFetchPlanRuns } from "./plan-runs";
import {
  AgenticListQueryOptions,
  OnError,
  isUsableId,
  readinessPollInterval,
} from "./policy";

/**
 * The plans. `withRunCounts` adds each plan's `runCount`, which reads every
 * workflow run: only the plans list asks for it.
 */
export const useFetchMigrationPlans = ({
  enabled = true,
  withRunCounts = false,
}: AgenticListQueryOptions & { withRunCounts?: boolean } = {}) => {
  const { data, isFetching, isInitialLoading, isSuccess, error, refetch } =
    useQuery({
      queryKey: agenticKeys.list(
        "plans",
        withRunCounts ? { runCounts: true } : undefined
      ),
      queryFn: () => getMigrationPlans({ runCounts: withRunCounts }),
      enabled,
      retry: agenticRetry,
      refetchInterval: (plans, query) =>
        pollThroughTransientErrors(query, readinessPollInterval(plans)),
    });
  return {
    migrationPlans: data || [],
    isFetching,
    isLoading: isInitialLoading,
    isSuccess,
    fetchError: error,
    refetch,
  };
};

/**
 * The Agents every plan names, including the plans the plans list leaves
 * out: an Agent's Delete check.
 */
export const useFetchPlanAgentUses = () => {
  const { data, isSuccess, error } = useQuery({
    queryKey: agenticKeys.list("plans", "agentUses"),
    queryFn: getPlanAgentUses,
    retry: agenticRetry,
  });
  return {
    planAgentUses: data || [],
    isSuccess,
    fetchError: error,
  };
};

/** Shared by the detail hook and the breadcrumbs: one cache entry. */
export const migrationPlanDetailQuery = (id: EntityId | undefined) => ({
  queryKey: agenticKeys.detail("plans", id ?? ""),
  queryFn: () => getMigrationPlanById(id ?? ""),
  enabled: isUsableId(id),
  retry: agenticRetry,
});

/**
 * A plan, with its `runCount` from its plan runs once they are read (the
 * same query as its Runs tab), so the plan shows while they load.
 */
export const useFetchMigrationPlanById = (id: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    ...migrationPlanDetailQuery(id),
    refetchInterval: (plan, query) =>
      pollThroughTransientErrors(query, readinessPollInterval([plan])),
  });
  const runs = useFetchPlanRuns(id, { enabled: isUsableId(id) });
  const runCount =
    runs.isLoading || runs.fetchError != null
      ? undefined
      : runs.planRuns.length;
  const migrationPlan = useMemo(
    () => (data != null && runCount != null ? { ...data, runCount } : data),
    [data, runCount]
  );
  return {
    migrationPlan,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

export const useCreateMigrationPlanMutation = (
  onSuccess: (plan: MigrationPlan) => void,
  onError: OnError
) => useAgenticMutation(createMigrationPlan, "plan", onSuccess, onError);

export const useUpdateMigrationPlanMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateMigrationPlan, "plan", onSuccess, onError);

export const useDeleteMigrationPlanMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteMigrationPlan,
    "plan",
    onSuccess,
    onError,
    (queryClient, _data, planId) =>
      queryClient.removeQueries({
        queryKey: agenticKeys.detail("plans", planId),
      })
  );

export const useAssignPlanToTargetProfileMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(assignPlanToTargetProfile, "plan", onSuccess, onError);
