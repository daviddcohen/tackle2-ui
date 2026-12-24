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

import { dropDeleted, putSaved } from "./cached-rows";
import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { OnError, isUsableId, verificationPollInterval } from "./policy";

export const useFetchProviders = () => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.list("providers"),
    queryFn: getProviders,
    enabled: capabilities.providers,
    retry: agenticRetry,
    refetchInterval: (providers, query) =>
      pollThroughTransientErrors(query, verificationPollInterval(providers)),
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
) => useAgenticMutation(createProvider, onSuccess, onError);

export const useUpdateProviderMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    updateProvider,
    onSuccess,
    onError,
    (queryClient, saved) => {
      putSaved<Provider>(queryClient, "providers", saved.id, (row) => ({
        ...saved,
        // A credential just picked reads as its id until the next read.
        credential:
          saved.credential?.id === row.credential?.id
            ? row.credential
            : saved.credential,
      }));
      // The models its endpoint listed before the save.
      queryClient.removeQueries({
        queryKey: agenticKeys.detail("availableModels", saved.id),
      });
    }
  );

export const useDeleteProviderMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteProvider,
    onSuccess,
    onError,
    (queryClient, _data, providerId) =>
      dropDeleted(queryClient, "providers", providerId)
  );

/**
 * Not retried: a failure is the endpoint's own answer, and the form then takes
 * a typed model ID at once.
 */
export const useFetchAvailableModels = (providerId: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, isSuccess, error } = useQuery({
    queryKey: agenticKeys.detail("availableModels", providerId ?? ""),
    queryFn: () => getAvailableModels(providerId ?? ""),
    enabled: capabilities.providers && isUsableId(providerId),
    retry: false,
  });
  return {
    availableModels: data || [],
    isFetching,
    isLoading: isInitialLoading,
    isSuccess,
    fetchError: error,
  };
};
