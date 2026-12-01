import { useQuery } from "@tanstack/react-query";

import { EntityId, SkillCollection } from "@app/agentic";
import {
  createSkillCollection,
  deleteSkillCollection,
  getSkillCollectionById,
  getSkillCollections,
  updateSkillCollection,
  updateSkillCollectionAgents,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { OnError, isUsableId, readinessPollInterval } from "./policy";

export const useFetchSkillCollections = () => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.list("skillCollections"),
    queryFn: getSkillCollections,
    retry: agenticRetry,
    refetchInterval: (collections, query) =>
      pollThroughTransientErrors(query, readinessPollInterval(collections)),
  });
  return {
    skillCollections: data || [],
    isLoading: isInitialLoading,
    isFetching,
    fetchError: error,
    refetch,
  };
};

/** Shared by the detail hook and the breadcrumbs: one cache entry. */
export const skillCollectionDetailQuery = (id: EntityId | undefined) => ({
  queryKey: agenticKeys.detail("skillCollections", id ?? ""),
  queryFn: () => getSkillCollectionById(id ?? ""),
  enabled: isUsableId(id),
  retry: agenticRetry,
});

export const useFetchSkillCollectionById = (id: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    ...skillCollectionDetailQuery(id),
    refetchInterval: (collection, query) =>
      pollThroughTransientErrors(query, readinessPollInterval([collection])),
  });
  return {
    skillCollection: data,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

export const useCreateSkillCollectionMutation = (
  onSuccess: (collection: SkillCollection) => void,
  onError: OnError
) =>
  useAgenticMutation(
    createSkillCollection,
    "skillCollection",
    onSuccess,
    onError
  );

export const useUpdateSkillCollectionMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    updateSkillCollection,
    "skillCollection",
    onSuccess,
    onError
  );

export const useDeleteSkillCollectionMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteSkillCollection,
    "skillCollection",
    onSuccess,
    onError,
    (queryClient, _data, collectionId) =>
      queryClient.removeQueries({
        queryKey: agenticKeys.detail("skillCollections", collectionId),
      })
  );

/** Sets the Agents that use a collection: a write to those Agents. */
export const useUpdateSkillCollectionAgentsMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(updateSkillCollectionAgents, "agent", onSuccess, onError);
