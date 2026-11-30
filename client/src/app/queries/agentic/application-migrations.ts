import { useQuery } from "@tanstack/react-query";

import {
  ApplicationMigrationView,
  StartApplicationMigrationsRequest,
  StartApplicationMigrationsResponse,
} from "@app/agentic";
import {
  getApplicationMigrations,
  resolveApplicationMigrationRequest,
  startApplicationMigrations,
} from "@app/api/rest/agentic";

import { pollUnlessErrored } from "../polling";
import { agenticRetry } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { OnError, migrationsPollInterval } from "./policy";

/**
 * Migration views for the given applications. The query is independent of the
 * inventory: it is disabled (and reports `isLoading: false`) when there are no
 * applications, and its errors never block the application list.
 */
export const useFetchApplicationMigrations = (applicationIds: number[]) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.list("applicationMigrations", {
      applicationIds: [...applicationIds].sort((a, b) => a - b),
    }),
    queryFn: () => getApplicationMigrations(applicationIds),
    enabled: applicationIds.length > 0,
    retry: agenticRetry,
    keepPreviousData: true,
    refetchInterval: (migrations, query) =>
      pollUnlessErrored(query, migrationsPollInterval(migrations)),
  });
  return {
    migrations: data || {},
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
  };
};

export const useResolveApplicationMigrationRequestMutation = (
  onSuccess: (migration: ApplicationMigrationView) => void,
  onError: OnError
) =>
  useAgenticMutation(
    resolveApplicationMigrationRequest,
    "runDecision",
    onSuccess,
    onError
  );

export const useStartApplicationMigrationsMutation = (
  onSuccess: (
    response: StartApplicationMigrationsResponse,
    request: StartApplicationMigrationsRequest
  ) => void,
  onError: OnError
) =>
  useAgenticMutation(
    startApplicationMigrations,
    "startMigrations",
    onSuccess,
    onError
  );
