import { QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";

import { StartPlanRunsRequest } from "@app/agentic";
import { getApplications, getIdentities } from "@app/api/rest";
import {
  MigrationReads,
  Translate,
  getApplicationMigrations,
  startPlanRuns,
} from "@app/api/rest/agentic";
import i18n from "@app/i18n";

import { pollThroughTransientErrors } from "../agentic-polling";
import { ApplicationsQueryKey } from "../applications";
import { IdentitiesQueryKey } from "../identities";
import { agenticRetry } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { POLL_RUN_MS, migrationsPollInterval } from "./policy";

export const translate: Translate = (key, values) => i18n.t(key, values ?? {});

/** Shares the applications and identities with the pages that poll them too. */
const cachedReads = (queryClient: QueryClient): MigrationReads => ({
  applications: () =>
    queryClient.fetchQuery({
      queryKey: [ApplicationsQueryKey],
      queryFn: getApplications,
      staleTime: POLL_RUN_MS,
    }),
  identities: () =>
    queryClient.fetchQuery({
      queryKey: [IdentitiesQueryKey],
      queryFn: getIdentities,
      staleTime: POLL_RUN_MS,
    }),
});

export const useFetchApplicationMigrations = (
  applicationIds: number[],
  { all = false }: { all?: boolean } = {}
) => {
  const queryClient = useQueryClient();
  // The query client does not change which views are read.
  // eslint-disable-next-line @tanstack/query/exhaustive-deps
  const result = useQuery({
    queryKey: agenticKeys.list("applicationMigrations", {
      applicationIds: [...applicationIds].sort((a, b) => a - b),
      ...(all && { all }),
    }),
    queryFn: () =>
      getApplicationMigrations(applicationIds, translate, {
        all,
        reads: cachedReads(queryClient),
      }),
    enabled: applicationIds.length > 0,
    retry: agenticRetry,
    keepPreviousData: true,
    refetchInterval: (migrations, query) =>
      pollThroughTransientErrors(query, migrationsPollInterval(migrations)),
  });
  return {
    migrations: result.data || {},
    /** True once a read succeeded, also when a later one fails. */
    hasMigrations: result.data != null,
    // A getter: only a component that reads it renders on every poll. Each
    // render of the inventory sorts all its applications.
    get isFetching() {
      return result.isFetching;
    },
    isLoading: result.isInitialLoading,
    fetchError: result.error,
    refetch: result.refetch,
  };
};

export interface StartPlanRunsAttempt {
  request: StartPlanRunsRequest;
  onProgress?: (done: number, total: number) => void;
}

export const useStartPlanRunsMutation = () =>
  useAgenticMutation(({ request, onProgress }: StartPlanRunsAttempt) =>
    startPlanRuns(request, translate, { onProgress })
  );
