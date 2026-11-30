import { useQuery } from "@tanstack/react-query";

import { EntityId, PlanRun } from "@app/agentic";
import {
  approveStageRun,
  getPlanRunById,
  getPlanRuns,
} from "@app/api/rest/agentic";

import { pollUnlessErrored } from "../polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { OnError, isUsableId, planRunsPollInterval } from "./policy";

export const useFetchPlanRuns = (planId?: EntityId) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.list("planRuns", { planId }),
    queryFn: () => getPlanRuns(planId),
    retry: agenticRetry,
    refetchInterval: (runs, query) =>
      pollUnlessErrored(query, planRunsPollInterval(runs ?? [])),
  });
  return {
    planRuns: data || [],
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
  };
};

/** Shared by the detail hook and the breadcrumbs: one cache entry. */
export const planRunDetailQuery = (id: EntityId | undefined) => ({
  queryKey: agenticKeys.detail("planRuns", id ?? ""),
  queryFn: () => getPlanRunById(id ?? ""),
  enabled: isUsableId(id),
  retry: agenticRetry,
});

export const useFetchPlanRun = (runId: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    ...planRunDetailQuery(runId),
    refetchInterval: (run: PlanRun | undefined, query) =>
      pollUnlessErrored(query, planRunsPollInterval(run ? [run] : [])),
  });
  return {
    planRun: data,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

/**
 * Approves the awaiting stage of a plan run. The server advances the run (next
 * stage, or completion after the last stage); the hook only refreshes.
 */
export const useApproveStageMutation = (
  onSuccess: (run: PlanRun) => void,
  onError: OnError
) =>
  useAgenticMutation(
    approveStageRun,
    "runDecision",
    onSuccess,
    onError,
    (queryClient, run) =>
      queryClient.setQueryData(agenticKeys.detail("planRuns", run.id), run)
  );
