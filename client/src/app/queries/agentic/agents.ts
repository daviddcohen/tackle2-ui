import { useQuery } from "@tanstack/react-query";

import { EntityId } from "@app/agentic";
import {
  createAgent,
  deleteAgent,
  getAgentById,
  getAgentModelUses,
  getAgents,
  updateAgent,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import {
  AgenticListQueryOptions,
  OnError,
  isUsableId,
  readinessPollInterval,
} from "./policy";

export const useFetchAgents = ({
  enabled = true,
}: AgenticListQueryOptions = {}) => {
  const { data, isFetching, isInitialLoading, isSuccess, error, refetch } =
    useQuery({
      queryKey: agenticKeys.list("agents"),
      queryFn: getAgents,
      enabled,
      retry: agenticRetry,
      refetchInterval: (agents, query) =>
        pollThroughTransientErrors(query, readinessPollInterval(agents)),
    });
  return {
    agents: data || [],
    isFetching,
    isLoading: isInitialLoading,
    isSuccess,
    fetchError: error,
    refetch,
  };
};

/**
 * The Models every Agent names, including the Agents the Agents list leaves
 * out: a Model's usage and its Delete check.
 */
export const useFetchAgentModelUses = () => {
  const { data, isSuccess, error } = useQuery({
    queryKey: agenticKeys.list("agents", "modelUses"),
    queryFn: getAgentModelUses,
    retry: agenticRetry,
  });
  return {
    agentModelUses: data || [],
    isSuccess,
    fetchError: error,
  };
};

/** Shared by the detail hook and the breadcrumbs: one cache entry. */
export const agentDetailQuery = (id: EntityId | undefined) => ({
  queryKey: agenticKeys.detail("agents", id ?? ""),
  queryFn: () => getAgentById(id ?? ""),
  enabled: isUsableId(id),
  retry: agenticRetry,
});

export const useFetchAgentById = (id: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    ...agentDetailQuery(id),
    refetchInterval: (agent, query) =>
      pollThroughTransientErrors(query, readinessPollInterval([agent])),
  });
  return {
    agent: data,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

export const useCreateAgentMutation = (
  onSuccess: (agent: Awaited<ReturnType<typeof createAgent>>) => void,
  onError: OnError
) => useAgenticMutation(createAgent, "agent", onSuccess, onError);

export const useUpdateAgentMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateAgent, "agent", onSuccess, onError);

export const useDeleteAgentMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteAgent,
    "agent",
    onSuccess,
    onError,
    (queryClient, _data, agentId) =>
      queryClient.removeQueries({
        queryKey: agenticKeys.detail("agents", agentId),
      })
  );
