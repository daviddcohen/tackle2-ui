import { UseQueryOptions, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { generatePath, useLocation } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { EntityId } from "@app/agentic";
import { getApplicationById } from "@app/api/rest/applications";
import {
  BreadcrumbEntry,
  useBreadcrumbs,
  useIncomingBreadcrumbs,
} from "@app/hooks/useBreadcrumbs";
import {
  agentDetailQuery,
  isUsableId,
  migrationPlanDetailQuery,
  planRunDetailQuery,
  skillCollectionDetailQuery,
  skillDetailQuery,
} from "@app/queries/agentic";
import { agenticRetry } from "@app/queries/retry";

const BREADCRUMB_APP_KEY = "breadcrumbOriginApplication";

// Compatibility for existing shared URLs. New navigation carries the complete trail in history state.
const originTypes = {
  agent: {
    path: DevPaths.agentDetails,
    param: "agentId",
    root: DevPaths.agents,
    title: "sidebar.agents",
    query: agentDetailQuery,
  },
  plan: {
    path: DevPaths.migrationPlanDetails,
    param: "planId",
    root: DevPaths.migrationPlans,
    title: "sidebar.plans",
    query: migrationPlanDetailQuery,
  },
  skill: {
    path: DevPaths.skillDetails,
    param: "skillId",
    root: DevPaths.skills,
    title: "sidebar.skills",
    query: skillDetailQuery,
  },
  collection: {
    path: DevPaths.skillCollectionDetails,
    param: "collectionId",
    // Collections are a tab of the Skills page.
    root: `${DevPaths.skills}?tab=collections`,
    title: "sidebar.skills",
    query: skillCollectionDetailQuery,
  },
  run: {
    path: DevPaths.planRunDetails,
    param: "runId",
    root: DevPaths.planRuns,
    title: "sidebar.planRuns",
    query: planRunDetailQuery,
  },
  app: {
    path: DevPaths.applicationDetails,
    param: "applicationId",
    root: DevPaths.applications,
    title: "sidebar.applicationInventory",
    query: (id: EntityId | undefined) => ({
      queryKey: [BREADCRUMB_APP_KEY, id ?? ""],
      queryFn: () => getApplicationById(id ?? ""),
      enabled: isUsableId(id),
      retry: agenticRetry,
    }),
  },
} satisfies Record<
  string,
  {
    path: string;
    param: string;
    root: string;
    title: string;
    query: (id: EntityId | undefined) => UseQueryOptions<{ name: string }>;
  }
>;

export const useEntityBreadcrumbs = (
  title: string,
  fallback: BreadcrumbEntry[]
) => {
  const { t } = useTranslation();
  const { search } = useLocation();
  const incoming = useIncomingBreadcrumbs();
  const params = new URLSearchParams(search);
  const from =
    params.get("from") ??
    (params.has("fromAgent") ? `agent-${params.get("fromAgent")}` : "");
  const match = /^(agent|plan|skill|collection|run|app)-(.+)$/.exec(from);
  const origin = match
    ? originTypes[match[1] as keyof typeof originTypes]
    : undefined;
  const id = match?.[2];
  // The entity's own detail query, so the cache (and rename invalidation) is
  // shared with the rest of the query layer.
  const query = (origin ?? originTypes.app).query(id);
  const { data } = useQuery<{ name: string }>({
    ...query,
    enabled: incoming === undefined && origin != null && query.enabled,
  });
  return useBreadcrumbs(
    title,
    origin && data && id != null
      ? [
          { title: t(origin.title), path: origin.root },
          {
            title: data.name,
            path: generatePath<string>(origin.path, {
              [origin.param]: String(id),
            }),
          },
        ]
      : fallback
  );
};
