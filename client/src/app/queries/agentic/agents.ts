import { useQuery } from "@tanstack/react-query";

import { Agent, EntityId } from "@app/agentic";
import {
  createAgent,
  deleteAgent,
  getAgentById,
  getAgentUses,
  getAgents,
  updateAgent,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { dropDeleted, nameFrom, putSaved } from "./cached-rows";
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
  const {
    data,
    isFetching,
    isInitialLoading,
    isSuccess,
    isRefetchError,
    error,
    refetch,
  } = useQuery({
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
    /** The last refresh failed; the list read before is still there. */
    isRefetchError,
    refetch,
  };
};

/**
 * Undefined while it cannot be read, so that a delete check does not read it as
 * unused.
 */
export const useFetchAgentUses = () => {
  const { data, isInitialLoading, error } = useQuery({
    queryKey: agenticKeys.list("agents", "uses"),
    queryFn: getAgentUses,
    retry: agenticRetry,
  });
  return {
    agentUses: error != null ? undefined : data,
    isLoading: isInitialLoading,
    fetchError: error,
  };
};

export const useFetchAgentById = (id: EntityId | undefined) => {
  const { data, isFetching, isLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.detail("agents", id ?? ""),
    queryFn: () => getAgentById(id ?? ""),
    enabled: isUsableId(id),
    retry: agenticRetry,
    refetchInterval: (agent, query) =>
      pollThroughTransientErrors(query, readinessPollInterval([agent])),
  });
  return {
    agent: data,
    isFetching,
    // Also while the first read is paused (offline).
    isLoading: isLoading && isUsableId(id),
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

export const useCreateAgentMutation = (
  onSuccess: (agent: Awaited<ReturnType<typeof createAgent>>) => void,
  onError: OnError
) => useAgenticMutation(createAgent, onSuccess, onError);

export const useUpdateAgentMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(updateAgent, onSuccess, onError, (queryClient, saved) =>
    putSaved<Agent>(queryClient, "agents", saved.id, (row) => ({
      ...saved,
      model: nameFrom(queryClient, "models", [row.model])(saved.model),
      otherModels: saved.otherModels?.map(
        nameFrom(queryClient, "models", row.otherModels)
      ),
      skills: saved.skills.map(nameFrom(queryClient, "skills", row.skills)),
      skillCollections: saved.skillCollections?.map(
        nameFrom(queryClient, "skillCollections", row.skillCollections)
      ),
    }))
  );

export const useDeleteAgentMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteAgent,
    onSuccess,
    onError,
    (queryClient, _data, agentId) => dropDeleted(queryClient, "agents", agentId)
  );
