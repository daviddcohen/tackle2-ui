import type { QueryStatus } from "@tanstack/react-query";

/**
 * A `refetchInterval` that pauses while the query is errored: a failing
 * endpoint is not polled again until a refetch (Try again, window focus)
 * brings it back. Used inline rather than spread into the options object, so
 * the hook's return type is still inferred.
 */
export const pollUnlessErrored = (
  query: { state: { status: QueryStatus } },
  refetchInterval: number | false
): number | false => (query.state.status === "error" ? false : refetchInterval);

/**
 * A `refetchInterval` that stops while a query that never loaded is errored:
 * refetching it would only put it back into the loading state, so the page
 * would flip between its loading and error states. A query with data keeps
 * its interval through errors (the data on screen stays and is refreshed
 * when the server recovers). Used inline, like `pollUnlessErrored`.
 */
export const pollUntilFirstLoadFails = (
  data: unknown,
  query: { state: { status: QueryStatus } },
  refetchInterval: number | false
): number | false =>
  data === undefined
    ? pollUnlessErrored(query, refetchInterval)
    : refetchInterval;
