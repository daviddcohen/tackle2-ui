import { QueryClient } from "@tanstack/react-query";

import { EntityId } from "@app/agentic";
import { resetSharedLists } from "@app/api/rest/agentic/lists";

const AGENTIC_QUERY_ROOT = "agentic";

export type AgenticQueryGroup =
  | "skills"
  | "skillCollections"
  | "models"
  | "providers"
  | "availableModels"
  | "agents"
  | "agentTestRuns"
  | "plans"
  | "planSkills"
  | "skillPlans"
  | "planRuns"
  | "applicationMigrations"
  | "agentRunObservability";

export const agenticKeys = {
  all: [AGENTIC_QUERY_ROOT] as const,
  group: (group: AgenticQueryGroup) => [AGENTIC_QUERY_ROOT, group] as const,
  list: (group: AgenticQueryGroup, params?: unknown) =>
    [AGENTIC_QUERY_ROOT, group, "list", params ?? null] as const,
  detail: (group: AgenticQueryGroup, id: EntityId) =>
    [AGENTIC_QUERY_ROOT, group, "detail", id] as const,
};

/**
 * Resources name and count each other, so any write refreshes them all. The
 * models of a provider's endpoint are left alone: reading them asks that
 * endpoint, and every save would wait for it.
 */
export const invalidateAgentic = (queryClient: QueryClient) => {
  resetSharedLists();
  const untouched: AgenticQueryGroup = "availableModels";
  return queryClient.invalidateQueries({
    queryKey: agenticKeys.all,
    predicate: ({ queryKey }) => queryKey[1] !== untouched,
  });
};
