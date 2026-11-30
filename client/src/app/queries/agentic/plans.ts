import { useQuery } from "@tanstack/react-query";

import { EntityId, MigrationPlan } from "@app/agentic";
import {
  assignPlanToTargetProfile,
  createMigrationPlan,
  deleteMigrationPlan,
  getMigrationPlanById,
  getMigrationPlans,
  updateMigrationPlan,
} from "@app/api/rest/agentic";

import { agenticRetry, isNotFoundError } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { AgenticListQueryOptions, OnError, isUsableId } from "./policy";

export const useFetchMigrationPlans = ({
  enabled = true,
}: AgenticListQueryOptions = {}) => {
  const { data, isFetching, isInitialLoading, isSuccess, error, refetch } =
    useQuery({
      queryKey: agenticKeys.list("plans"),
      queryFn: getMigrationPlans,
      enabled,
      retry: agenticRetry,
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

/** Shared by the detail hook and the breadcrumbs: one cache entry. */
export const migrationPlanDetailQuery = (id: EntityId | undefined) => ({
  queryKey: agenticKeys.detail("plans", id ?? ""),
  queryFn: () => getMigrationPlanById(id ?? ""),
  enabled: isUsableId(id),
  retry: agenticRetry,
});

export const useFetchMigrationPlanById = (id: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, error } = useQuery({
    ...migrationPlanDetailQuery(id),
  });
  return {
    migrationPlan: data,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    isNotFound: isNotFoundError(error),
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
