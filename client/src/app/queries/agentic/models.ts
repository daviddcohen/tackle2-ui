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

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { OnError, POLL_FAST_MS, hasPendingVerification } from "./policy";

/** `enabled: false` skips the request (for example where the list is not read). */
export const useFetchModels = ({
  enabled = true,
}: { enabled?: boolean } = {}) => {
  const { data, isFetching, isInitialLoading, isSuccess, error, refetch } =
    useQuery({
      queryKey: agenticKeys.list("models"),
      queryFn: getModels,
      enabled,
      retry: agenticRetry,
      refetchInterval: (models, query) =>
        pollThroughTransientErrors(
          query,
          hasPendingVerification(models) ? POLL_FAST_MS : false
        ),
    });
  return {
    models: data || [],
    isFetching,
    isLoading: isInitialLoading,
    isSuccess,
    fetchError: error,
    refetch,
  };
};

export const useCreateModelMutation = (
  onSuccess: (model: ModelProjection) => void,
  onError: OnError
) => useAgenticMutation(createModel, "model", onSuccess, onError);

export const useUpdateModelMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateModel, "model", onSuccess, onError);

export const useDeleteModelMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(deleteModel, "model", onSuccess, onError);

export const useSetDefaultModelMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(setDefaultModel, "model", onSuccess, onError);
