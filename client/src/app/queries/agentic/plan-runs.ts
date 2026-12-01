import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { EntityId, PlanRun, withStageAgentRuns } from "@app/agentic";
import {
  approveStageRun,
  deletePlanRun,
  getPlanRunById,
  getPlanRuns,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { translate } from "./application-migrations";
import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { useFetchPlanRunAgentRuns } from "./observability";
import {
  AgenticListQueryOptions,
  OnError,
  isUsableId,
  planRunsPollInterval,
} from "./policy";

/**
 * Plan runs, of one plan and of one application when given (the batches
 * the application is in).
 */
export const useFetchPlanRuns = (
  planId?: EntityId,
  {
    applicationId,
    enabled = true,
  }: { applicationId?: number } & AgenticListQueryOptions = {}
) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.list("planRuns", { planId, applicationId }),
    queryFn: () => getPlanRuns(planId, { applicationId }),
    enabled,
    retry: agenticRetry,
    refetchInterval: (runs, query) =>
      pollThroughTransientErrors(query, planRunsPollInterval(runs ?? [])),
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

/**
 * A plan run, with its stages' times and failure reasons from their agent
 * runs once those are read (`withStageAgentRuns`; the same query as the
 * pages' agent run views).
 */
export const useFetchPlanRun = (runId: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    ...planRunDetailQuery(runId),
    refetchInterval: (run: PlanRun | undefined, query) =>
      pollThroughTransientErrors(query, planRunsPollInterval(run ? [run] : [])),
  });
  const { agentRuns } = useFetchPlanRunAgentRuns(runId, data?.status);
  const planRun = useMemo(
    () => (data != null ? withStageAgentRuns(data, agentRuns) : undefined),
    [data, agentRuns]
  );
  return {
    planRun,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

/**
 * Approves the awaiting stage of a plan run. The server advances the run (next
 * stage, or completion after the last stage); the hook only refetches.
 */
export const useApproveStageMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    (request: Parameters<typeof approveStageRun>[0]) =>
      approveStageRun(request, translate),
    "runDecision",
    onSuccess,
    onError
  );

/**
 * Deletes a plan run that has not started (`deletePlanRun`), and drops its
 * detail query.
 */
export const useDeletePlanRunMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    (runId: EntityId) => deletePlanRun(runId, translate),
    "planRunDelete",
    onSuccess,
    onError,
    (queryClient, _data, runId) =>
      queryClient.removeQueries({
        queryKey: agenticKeys.detail("planRuns", runId),
      })
  );
