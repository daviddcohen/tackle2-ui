import type { QueryStatus } from "@tanstack/react-query";
import { isAxiosError } from "axios";

import { pollUntilFirstLoadFails } from "./polling";

/**
 * Polling policy shared by the agentic `useFetch*` hooks.
 *
 * The agentic pages poll the Hub every few seconds. When the Hub is
 * misconfigured (typically its ServiceAccount is denied by RBAC), the default
 * react-query behaviour (three exponential-backoff retries per fetch, then
 * poll again) keeps the query "fetching" almost continuously, so the tables
 * render a spinner instead of the error. Retries are bounded
 * (`agenticRetry`), and a query that never loaded stops polling once it
 * fails: the error state's Try again and window focus bring it back.
 *
 * A query that has data keeps polling through a transient failure (a 5xx,
 * the Hub restarting, a network error): the page keeps what it read, says
 * it could not refresh it, and catches up by itself once the Hub answers
 * again. A 4xx is not transient (asking again gets the same answer), so it
 * stops polling like a first failure does.
 *
 * Used inline rather than spread into the options object: a pre-typed
 * `refetchInterval` callback would feed `unknown` into react-query's `TData`
 * inference and erase the hook's return type.
 */
export const AGENTIC_QUERY_RETRY = 1;

/** A 4xx answer: the same request gets the same answer. */
export const isClientError = (error: unknown) => {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  return status != null && status >= 400 && status < 500;
};

/**
 * The agentic `refetchInterval` (see above): `refetchInterval`, except none
 * while a query that never loaded is errored or after a 4xx.
 */
export const pollThroughTransientErrors = (
  query: { state: { status: QueryStatus; data?: unknown; error?: unknown } },
  refetchInterval: number | false
): number | false =>
  query.state.status === "error" && isClientError(query.state.error)
    ? false
    : pollUntilFirstLoadFails(query.state.data, query, refetchInterval);
