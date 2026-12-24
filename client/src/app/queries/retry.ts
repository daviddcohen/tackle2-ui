import { useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";

import { AGENTIC_QUERY_RETRY, isClientError } from "./agentic-polling";

export const isNotFoundError = (error: unknown) =>
  isAxiosError(error) && error.response?.status === 404;

/** A missing entity stays missing, so its page says so at once. */
export const useRetryUnlessNotFound = () => {
  const fallback = useQueryClient().getDefaultOptions().queries?.retry ?? 3;
  return (failureCount: number, error: unknown) => {
    if (isNotFoundError(error)) return false;
    if (typeof fallback === "function") return fallback(failureCount, error);
    if (typeof fallback === "number") return failureCount < fallback;
    return fallback;
  };
};

/**
 * An entity that is missing, or was deleted after it loaded, is not asked for
 * on every poll.
 */
export const pollUnlessNotFound = (
  query: { state: { error?: unknown } },
  refetchInterval: number | false
): number | false =>
  isNotFoundError(query.state.error) ? false : refetchInterval;

/** A resource that is missing or forbidden does not appear by asking again. */
export const agenticRetry = (failureCount: number, error: unknown) =>
  !isClientError(error) && failureCount < AGENTIC_QUERY_RETRY;
