import {
  QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { AxiosError } from "axios";

import { AgenticMutationKind, invalidateAgentic } from "./keys";
import { OnError } from "./policy";

/**
 * The one shape of an agentic write: run `mutationFn`, call `onSuccess` or
 * `onError`, and in both cases invalidate the groups `MUTATION_EFFECTS` lists
 * for `effect`. A write that fails part way may have changed some objects
 * already (a fan-out over several resources, or a Hub write that rewrites
 * the references of other resources), so a failure refreshes too.
 *
 * The invalidation promise is returned from `onSettled`, so the mutation
 * stays pending until the refetch of what it changed settles. `onSuccess`
 * runs before `onSettled`, so a caller that closes its form in `onSuccess`
 * closes it before that refetch; a caller that awaits `mutateAsync` keeps
 * its Save spinner until the new data is on screen.
 *
 * `updateCache` runs first on success, for a write whose result replaces or
 * removes a cached entry (a deleted entity's detail query, an approved run).
 */
export const useAgenticMutation = <TData, TVariables>(
  mutationFn: (variables: TVariables) => Promise<TData>,
  effect: AgenticMutationKind,
  onSuccess: (data: TData, variables: TVariables) => void,
  onError: OnError,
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
      onSuccess(data, variables);
    },
    onError,
    onSettled: () => invalidateAgentic(queryClient, effect),
  });
};
