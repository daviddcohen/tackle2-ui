import { useQuery } from "@tanstack/react-query";

import { AgentTestRun, EntityId, isTerminalRunPhase } from "@app/agentic";
import { getAgentTestRuns, startAgentTestRun } from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { OnError, POLL_RUN_MS, isUsableId } from "./policy";

export const useFetchAgentTestRuns = (agentId?: EntityId) => {
  const { data, isFetching, isFetchedAfterMount, isLoading, error, refetch } =
    useQuery({
      queryKey: agenticKeys.list("agentTestRuns", { agentId }),
      queryFn: () => getAgentTestRuns(agentId),
      enabled: isUsableId(agentId),
      retry: agenticRetry,
      refetchInterval: (runs, query) =>
        pollThroughTransientErrors(
          query,
          (runs ?? []).some((run) => !isTerminalRunPhase(run.phase))
            ? POLL_RUN_MS
            : false
        ),
    });
  return {
    agentTestRuns: data || [],
    isFetching,
    isFetchedAfterMount,
    // Also while the first read is paused (offline).
    isLoading: isLoading && isUsableId(agentId),
    fetchError: error,
    refetch,
  };
};

export const useStartAgentTestRunMutation = (
  onSuccess: (run: AgentTestRun) => void,
  onError: OnError
) => useAgenticMutation(startAgentTestRun, onSuccess, onError);
