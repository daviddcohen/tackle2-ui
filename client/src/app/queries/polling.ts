import { useState } from "react";
import type { QueryStatus } from "@tanstack/react-query";

/**
 * A failing endpoint is not polled again until Try again or window focus brings
 * it back. Used inline, so that the hook's return type is still inferred.
 */
export const pollUnlessErrored = (
  query: { state: { status: QueryStatus } },
  refetchInterval: number | false
): number | false => (query.state.status === "error" ? false : refetchInterval);

/**
 * Polling a query that never loaded would make its page flip between loading
 * and error. One with data goes on, and catches up when the server recovers.
 */
export const pollUntilFirstLoadFails = (
  data: unknown,
  query: { state: { status: QueryStatus } },
  refetchInterval: number | false
): number | false =>
  data === undefined
    ? pollUnlessErrored(query, refetchInterval)
    : refetchInterval;

/**
 * A query that polls on after its first load failed goes back to loading on
 * each poll. This keeps its error on screen until the server answers.
 */
export const useFirstLoadState = <TError>({
  isLoading,
  error,
  errorUpdatedAt,
}: {
  isLoading: boolean;
  error: TError | null;
  errorUpdatedAt: number;
}): { isLoading: boolean; error: TError | null } => {
  const [last, setLast] = useState({ error, errorUpdatedAt });
  if (error != null && last.errorUpdatedAt !== errorUpdatedAt) {
    setLast({ error, errorUpdatedAt });
  }
  return isLoading &&
    last.error != null &&
    last.errorUpdatedAt === errorUpdatedAt
    ? { isLoading: false, error: last.error }
    : { isLoading, error };
};
