import { useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";

import { AGENTIC_QUERY_RETRY } from "./agentic-polling";

export const isNotFoundError = (error: unknown) =>
  isAxiosError(error) && error.response?.status === 404;

/**
 * The query client's retry rule, except that a 404 is never retried: a
 * missing entity stays missing, so its page says so right away (as the
 * agentic queries do) instead of after the retries.
 */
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
 * The agentic queries' rule: retry a transient failure once, never a 4xx (a
 * missing or forbidden resource does not appear by asking again).
 */
export const agenticRetry = (failureCount: number, error: unknown) => {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (status != null && status >= 400 && status < 500) return false;
  return failureCount < AGENTIC_QUERY_RETRY;
};
