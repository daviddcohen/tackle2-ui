import {
  QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { AxiosError } from "axios";

import { invalidateAgentic } from "./keys";
import { OnError } from "./policy";

/**
 * Refreshes every agentic query after a write, also after one that failed,
 * which may have changed some objects. A save stays pending until what is on
 * screen is read again; a failed one can be tried again at once.
 */
export const useAgenticMutation = <TData, TVariables>(
  mutationFn: (variables: TVariables) => Promise<TData>,
  onSuccess?: (data: TData, variables: TVariables) => void,
  onError?: OnError,
  updateCache?: (
    queryClient: QueryClient,
    data: TData,
    variables: TVariables
  ) => void
) => {
  const queryClient = useQueryClient();
  return useMutation<TData, AxiosError, TVariables>({
    mutationFn,
    onSuccess: (data, variables) => {
      updateCache?.(queryClient, data, variables);
      onSuccess?.(data, variables);
    },
    onError,
    onSettled: (_data, error) => {
      const refreshed = invalidateAgentic(queryClient);
      return error == null ? refreshed : undefined;
    },
  });
};
