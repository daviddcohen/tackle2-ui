import { useQuery } from "@tanstack/react-query";

import { EntityId, Provider } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import {
  createProvider,
  deleteProvider,
  getAvailableModels,
  getProviders,
  updateProvider,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import {
  OnError,
  POLL_FAST_MS,
  hasPendingVerification,
  isUsableId,
} from "./policy";

/**
 * The model providers. Off while `providers` is (no Hub serves them yet):
 * nothing is requested and the list is empty.
 */
export const useFetchProviders = () => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.list("providers"),
    queryFn: getProviders,
    enabled: capabilities.providers,
    retry: agenticRetry,
    refetchInterval: (providers, query) =>
      pollThroughTransientErrors(
        query,
        hasPendingVerification(providers) ? POLL_FAST_MS : false
      ),
  });
  return {
    providers: data || [],
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
  };
};

export const useCreateProviderMutation = (
  onSuccess: (provider: Provider) => void,
  onError: OnError
) => useAgenticMutation(createProvider, "provider", onSuccess, onError);

export const useUpdateProviderMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateProvider, "provider", onSuccess, onError);

export const useDeleteProviderMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(deleteProvider, "provider", onSuccess, onError);

/** The models a provider offers; off while `providers` is, as above. */
export const useFetchAvailableModels = (providerId: EntityId | undefined) => {
  const { data, isFetching, error } = useQuery({
    queryKey: agenticKeys.detail("availableModels", providerId ?? ""),
    queryFn: () => getAvailableModels(providerId ?? ""),
    enabled: capabilities.providers && isUsableId(providerId),
    retry: agenticRetry,
  });
  return {
    availableModels: data || [],
    isFetching,
    fetchError: error,
  };
};
