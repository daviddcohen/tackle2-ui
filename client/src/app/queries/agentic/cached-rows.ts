/**
 * Changes the cached rows after a write. A page keeps its rows while the next
 * read is slow or fails, and Edit starts from them: an old row would write old
 * values back over the save.
 */
import { Query, QueryClient } from "@tanstack/react-query";

import { EntityId, EntityRef } from "@app/agentic";
import { resetSharedLists } from "@app/api/rest/agentic/lists";

import { AgenticQueryGroup, agenticKeys } from "./keys";

const listsOf = (group: AgenticQueryGroup) =>
  agenticKeys.list(group).slice(0, 3);

/** Not the lists of another shape, such as `"uses"`. */
const isRowsOrDetail = ({ queryKey }: Query) =>
  queryKey[2] === "detail" || typeof queryKey[3] !== "string";

/**
 * What the write does not know, such as a count, comes from the row. A read in
 * flight began before the write, so it is canceled.
 */
export const putSaved = <T extends { id: EntityId }>(
  queryClient: QueryClient,
  group: AgenticQueryGroup,
  id: EntityId,
  toSaved: (row: T) => T
) => {
  void queryClient.cancelQueries({ queryKey: agenticKeys.group(group) });
  queryClient.setQueriesData<T[]>(
    { queryKey: listsOf(group), predicate: isRowsOrDetail },
    (rows) => rows?.map((row) => (row.id === id ? toSaved(row) : row))
  );
  queryClient.setQueryData<T>(agenticKeys.detail(group, id), (row) =>
    row != null ? toSaved(row) : undefined
  );
};

export const dropDeleted = (
  queryClient: QueryClient,
  group: AgenticQueryGroup,
  id: EntityId
) => {
  void queryClient.cancelQueries({ queryKey: listsOf(group) });
  queryClient.setQueriesData<{ id: EntityId }[]>(
    { queryKey: listsOf(group) },
    (rows) => rows?.filter((row) => row.id !== id)
  );
  queryClient.removeQueries({ queryKey: agenticKeys.detail(group, id) });
};

/**
 * For a write from another entity's page, which does not return these rows: a
 * page that shows them reads them again.
 */
export const forgetRows = (
  queryClient: QueryClient,
  group: AgenticQueryGroup
) => {
  // The new read must not join one that began before the write.
  resetSharedLists();
  void queryClient.resetQueries({
    queryKey: agenticKeys.group(group),
    predicate: isRowsOrDetail,
  });
};

/** From the list when it was read, else as the row named them, else the id. */
export const nameFrom = (
  queryClient: QueryClient,
  group: AgenticQueryGroup,
  rowRefs: readonly EntityRef[] = []
) => {
  const listed =
    queryClient.getQueryData<EntityRef[]>(agenticKeys.list(group)) ?? [];
  const names = new Map(
    [...rowRefs, ...listed].map(({ id, name }) => [id, name])
  );
  return (ref: EntityRef): EntityRef => ({
    ...ref,
    name: names.get(ref.id) ?? ref.name,
  });
};
