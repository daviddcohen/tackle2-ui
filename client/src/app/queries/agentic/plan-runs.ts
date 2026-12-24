import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { PlanRun, withStageAgentRuns } from "@app/agentic";
import { type PlanRunContext, toRunSkills } from "@app/agentic/adapters";
import { capabilities } from "@app/agentic/capabilities";
import {
  PlanRunCancellations,
  PlanRunDecisions,
  PlanRunDeletions,
  PlanRunRead,
  PlanRunsFilter,
  cancelPlanRuns,
  decidePlanRuns,
  deletePlanRuns,
  getPlanRun,
  getPlanRuns,
  readPlanRunContext,
  readPlanSkillSources,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { translate } from "./application-migrations";
import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import {
  agentRunObservabilityKeys,
  useFetchPlanRunAgentRuns,
} from "./observability";
import {
  AgenticListQueryOptions,
  OnError,
  POLL_AWAITING_DECISION_MS,
  isUsableId,
  planRunsPollInterval,
} from "./policy";
import { useReadWithRunContext } from "./run-context";

/**
 * Cached in the `planRuns` group, so that a write which renames a plan or an
 * agent reads the names again.
 */
const planRunContext = {
  queryKey: agenticKeys.list("planRuns", "context"),
  queryFn: readPlanRunContext,
};

const lackingNames = (
  runs: readonly PlanRun[],
  { planNames, applicationNames }: PlanRunContext
) =>
  runs.flatMap(({ plan, application }) => [
    ...(planNames?.has(plan.id) ? [] : [`plan:${plan.id}`]),
    ...(application == null || applicationNames?.has(application.id)
      ? []
      : [`application:${application.id}`]),
  ]);

/**
 * `refreshIdle` also polls while no run is active. It is off by default because
 * each read returns every run the Hub has.
 */
export const useFetchPlanRuns = ({
  planId,
  applicationId,
  enabled = true,
  refreshIdle = false,
}: PlanRunsFilter &
  AgenticListQueryOptions & { refreshIdle?: boolean } = {}) => {
  const readWithContext = useReadWithRunContext(planRunContext);
  const { data, isFetching, isInitialLoading, isRefetchError, error, refetch } =
    useQuery({
      queryKey: agenticKeys.list("planRuns", { planId, applicationId }),
      queryFn: () =>
        readWithContext(
          (context) => getPlanRuns({ planId, applicationId }, context),
          lackingNames
        ),
      enabled,
      retry: agenticRetry,
      refetchInterval: (runs, query) =>
        pollThroughTransientErrors(
          query,
          planRunsPollInterval(runs ?? []) ||
            (refreshIdle && POLL_AWAITING_DECISION_MS)
        ),
    });
  return {
    planRuns: data || [],
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    isRefetchError,
    refetch,
  };
};

/**
 * A plan run with the times, the failure reasons and the skills that come from
 * its stage agent runs, once those are read.
 */
export const useFetchPlanRun = (name: string | undefined) => {
  const readWithContext = useReadWithRunContext(planRunContext);
  const { data, isFetching, isLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.detail("planRuns", name ?? ""),
    queryFn: () =>
      readWithContext(
        (context) => getPlanRun(name ?? "", context),
        (read, context) => lackingNames([read.planRun], context)
      ),
    enabled: isUsableId(name),
    retry: agenticRetry,
    refetchInterval: (read: PlanRunRead | undefined, query) =>
      pollThroughTransientErrors(
        query,
        planRunsPollInterval(read != null ? [read.planRun] : [])
      ),
  });
  const read = data?.planRun;
  const {
    agentRuns,
    isLoading: agentRunsLoading,
    fetchError: agentRunsFetchError,
    refetch: refetchAgentRuns,
  } = useFetchPlanRunAgentRuns(read != null ? name : undefined, read?.status);
  // In the `planSkills` group: a write to a skill or an agent reads it again.
  const { data: skillSources, isInitialLoading: skillSourcesLoading } =
    useQuery({
      queryKey: agenticKeys.list("planSkills", "sources"),
      queryFn: readPlanSkillSources,
      enabled: capabilities.runSkills && read != null,
      retry: agenticRetry,
    });
  const skillsLoading = agentRunsLoading || skillSourcesLoading;
  const planRun = useMemo(() => {
    if (data == null) return undefined;
    return {
      ...withStageAgentRuns(data.planRun, agentRuns),
      skills:
        capabilities.runSkills && !skillsLoading
          ? toRunSkills(data.workflowRun, data.planRun, agentRuns, skillSources)
          : undefined,
    };
  }, [data, agentRuns, skillSources, skillsLoading]);
  return {
    planRun,
    skillsLoading,
    agentRuns,
    agentRunsLoading,
    agentRunsFetchError,
    refetchAgentRuns,
    isFetching,
    // Also while the first read is paused (offline).
    isLoading: isLoading && isUsableId(name),
    fetchError: error,
    isNotFound: isNotFoundError(error),
    // The agent runs are read from the workflow run, so they come second.
    refetch: async () => {
      const { data: reread } = await refetch();
      if (reread != null) await refetchAgentRuns();
    },
  };
};

export const useDecidePlanRunsMutation = (
  onSuccess?: (result: PlanRunDecisions) => void,
  onError?: OnError
) =>
  useAgenticMutation(
    (request: Parameters<typeof decidePlanRuns>[0]) =>
      decidePlanRuns(request, translate),
    onSuccess,
    onError
  );

export const useCancelPlanRunsMutation = (
  onSuccess?: (result: PlanRunCancellations) => void,
  onError?: OnError
) =>
  useAgenticMutation(
    (names: readonly string[]) => cancelPlanRuns(names, translate),
    onSuccess,
    onError
  );

/**
 * The deleted runs leave the cache after `onSuccess`, so that a page which
 * shows one can stop reading it first.
 */
export const useDeletePlanRunsMutation = (
  onSuccess?: (result: PlanRunDeletions) => void,
  onError?: OnError
) => {
  const queryClient = useQueryClient();
  return useAgenticMutation(
    (names: readonly string[]) => deletePlanRuns(names, translate),
    (result: PlanRunDeletions) => {
      onSuccess?.(result);
      result.deleted.forEach((name) => {
        queryClient.removeQueries({
          queryKey: agenticKeys.detail("planRuns", name),
        });
        queryClient.removeQueries({
          queryKey: agentRunObservabilityKeys.planRun(name),
        });
      });
    },
    onError
  );
};
