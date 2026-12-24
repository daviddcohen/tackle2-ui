import { useQuery } from "@tanstack/react-query";

import { ModelProjection } from "@app/agentic";
import {
  createModel,
  deleteModel,
  getModels,
  setDefaultModel,
  updateModel,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry } from "../retry";

import { translate } from "./application-migrations";
import { dropDeleted, nameFrom, putSaved } from "./cached-rows";
import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { OnError, verificationPollInterval } from "./policy";

/** What a Model's verification checks. */
const connectionOf = (model: ModelProjection) =>
  `${model.isRuntimeProvider}|${model.provider.id}|${model.model}|${model.contextWindow}|${model.endpoint}`;

export const useFetchModels = () => {
  const {
    data,
    isFetching,
    isInitialLoading,
    isSuccess,
    isRefetchError,
    error,
    refetch,
  } = useQuery({
    queryKey: agenticKeys.list("models"),
    queryFn: () => getModels(translate),
    retry: agenticRetry,
    refetchInterval: (models, query) =>
      pollThroughTransientErrors(query, verificationPollInterval(models)),
  });
  return {
    models: data || [],
    isFetching,
    isLoading: isInitialLoading,
    isSuccess,
    fetchError: error,
    /** The last refresh failed; the list read before is still there. */
    isRefetchError,
    refetch,
  };
};

export const useCreateModelMutation = (
  onSuccess: (model: ModelProjection) => void,
  onError: OnError
) => useAgenticMutation(createModel, onSuccess, onError);

export const useUpdateModelMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(updateModel, onSuccess, onError, (queryClient, saved) =>
    putSaved<ModelProjection>(queryClient, "models", saved.id, (row) => ({
      ...saved,
      provider: saved.isRuntimeProvider
        ? row.provider
        : nameFrom(queryClient, "providers", [row.provider])(saved.provider),
      isOrganizationDefault: row.isOrganizationDefault,
      // A new name or description keeps the verification.
      ...(connectionOf(saved) === connectionOf(row)
        ? {
            verificationStatus: row.verificationStatus,
            statusReason: row.statusReason,
          }
        : {}),
    }))
  );

export const useDeleteModelMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteModel,
    onSuccess,
    onError,
    (queryClient, _data, modelId) => dropDeleted(queryClient, "models", modelId)
  );

export const useSetDefaultModelMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(setDefaultModel, onSuccess, onError);
