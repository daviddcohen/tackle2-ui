import { QueryClient, QueryKey, useQueryClient } from "@tanstack/react-query";

/** No view observes these queries, so they need a cache time of their own. */
const RUN_CONTEXT_STALE_MS = 60_000;

export interface RunContextQuery<Context> {
  queryKey: QueryKey;
  queryFn: () => Promise<Context>;
}

/**
 * The ids that a context does not have a name for, although it was read after
 * the run named them (a deleted application). They do not cause another read.
 */
const knownLacking = new WeakMap<object, ReadonlySet<string>>();

/**
 * Reads with the cached names, so that a poll reads only the run. When the run
 * names something new (`lacking`), the names are read again.
 */
const readWithRunContext = async <Context extends object, Value>(
  queryClient: QueryClient,
  context: RunContextQuery<Context>,
  read: (context: Promise<Context>) => Promise<Value>,
  lacking: (value: Value, context: Context) => readonly string[]
): Promise<Value> => {
  const askedAt = Date.now();
  // `knownLacking` is keyed by the context object, so it must stay the same.
  const options = {
    ...context,
    staleTime: RUN_CONTEXT_STALE_MS,
    cacheTime: RUN_CONTEXT_STALE_MS,
    structuralSharing: false,
  };
  const cached = queryClient.fetchQuery(options);
  const value = await read(cached);
  const held = await cached;
  const known = knownLacking.get(held);
  const lacked = lacking(value, held).filter((id) => !known?.has(id));
  if (lacked.length === 0) return value;
  const readNow =
    (queryClient.getQueryState(context.queryKey)?.dataUpdatedAt ?? 0) >=
    askedAt;
  if (readNow) {
    knownLacking.set(held, new Set([...(known ?? []), ...lacked]));
    return value;
  }
  const fresh = await queryClient.fetchQuery({ ...options, staleTime: 0 });
  const reread = await read(Promise.resolve(fresh));
  knownLacking.set(
    fresh,
    new Set([...(knownLacking.get(fresh) ?? []), ...lacking(reread, fresh)])
  );
  return reread;
};

export const useReadWithRunContext = <Context extends object>(
  context: RunContextQuery<Context>
) => {
  const queryClient = useQueryClient();
  return <Value>(
    read: (context: Promise<Context>) => Promise<Value>,
    lacking: (value: Value, context: Context) => readonly string[]
  ) => readWithRunContext(queryClient, context, read, lacking);
};
