import { DevPaths } from "@app/Paths";
import { serializeFilterUrlParams } from "@app/hooks/table-controls";
import {
  planRunsFilterKeys,
  planRunsPersistenceKeyPrefix,
} from "@app/pages/agentic/plan-runs/plan-runs-paths";

/**
 * Deep link to the plan runs page with filter chips pre-applied: the
 * canonical landing after a launch (the runs page filtered to what was just
 * launched) and the target for per-application run views. Values must match
 * the page's row values exactly: application ids and workflowRef
 * names.
 */
export function workflowRunsPath(filters?: {
  application?: string[];
  workflow?: string[];
}): string {
  const serialized = serializeFilterUrlParams({
    [planRunsFilterKeys.application]: filters?.application,
    [planRunsFilterKeys.plan]: filters?.workflow,
  }).filters;
  if (!serialized) return DevPaths.planRuns;
  const query = new URLSearchParams({
    [`${planRunsPersistenceKeyPrefix}:filters`]: serialized,
  });
  return `${DevPaths.planRuns}?${query}`;
}
