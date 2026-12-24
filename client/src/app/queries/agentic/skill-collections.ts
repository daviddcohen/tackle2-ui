import { useQuery, useQueryClient } from "@tanstack/react-query";

import { EntityId, SkillCollection } from "@app/agentic";
import {
  OwnerWritesError,
  createSkillCollection,
  deleteSkillCollection,
  getSkillCollectionById,
  getSkillCollections,
  updateSkillCollection,
  updateSkillCollectionAgents,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { dropDeleted, forgetRows } from "./cached-rows";
import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import {
  AgenticListQueryOptions,
  OnError,
  isUsableId,
  readinessPollInterval,
} from "./policy";

export const useFetchSkillCollections = ({
  enabled = true,
}: AgenticListQueryOptions = {}) => {
  const { data, isFetching, isInitialLoading, isSuccess, error, refetch } =
    useQuery({
      queryKey: agenticKeys.list("skillCollections"),
      queryFn: getSkillCollections,
      enabled,
      retry: agenticRetry,
      refetchInterval: (collections, query) =>
        pollThroughTransientErrors(query, readinessPollInterval(collections)),
    });
  return {
    skillCollections: data || [],
    isLoading: isInitialLoading,
    isFetching,
    isSuccess,
    fetchError: error,
    refetch,
  };
};

export const useFetchSkillCollectionById = (id: EntityId | undefined) => {
  const { data, isFetching, isLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.detail("skillCollections", id ?? ""),
    queryFn: () => getSkillCollectionById(id ?? ""),
    enabled: isUsableId(id),
    retry: agenticRetry,
    refetchInterval: (collection, query) =>
      pollThroughTransientErrors(query, readinessPollInterval([collection])),
  });
  return {
    skillCollection: data,
    isFetching,
    // Also while the first read is paused (offline).
    isLoading: isLoading && isUsableId(id),
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

export const useCreateSkillCollectionMutation = (
  onSuccess: (collection: SkillCollection) => void,
  onError: OnError
) => useAgenticMutation(createSkillCollection, onSuccess, onError);

export const useUpdateSkillCollectionMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateSkillCollection, onSuccess, onError);

export const useDeleteSkillCollectionMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteSkillCollection,
    onSuccess,
    onError,
    (queryClient, _data, collectionId) =>
      dropDeleted(queryClient, "skillCollections", collectionId)
  );

/** Some agents may be written also when it fails. */
export const useUpdateSkillCollectionAgentsMutation = (
  onSuccess: () => void,
  onError: OnError
) => {
  const queryClient = useQueryClient();
  const forgetAgents = () => forgetRows(queryClient, "agents");
  return useAgenticMutation(
    updateSkillCollectionAgents,
    onSuccess,
    (error) => {
      if (error instanceof OwnerWritesError && error.result.done.length > 0) {
        forgetAgents();
      }
      onError(error);
    },
    forgetAgents
  );
};
