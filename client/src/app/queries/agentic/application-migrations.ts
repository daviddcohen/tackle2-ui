import { useQuery } from "@tanstack/react-query";

import {
  StartApplicationMigrationsRequest,
  StartApplicationMigrationsResponse,
} from "@app/agentic";
import {
  Translate,
  getApplicationMigrations,
  resolveApplicationMigrationRequest,
  startApplicationMigrations,
} from "@app/api/rest/agentic";
import i18n from "@app/i18n";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { OnError, migrationsPollInterval } from "./policy";

/**
 * The words the client itself gives a composed preflight or a refused
 * start or decision: the app's translations (the instance react-i18next
 * renders with).
 */
/** The app's translations, for the messages the REST layer words. */
export const translate: Translate = (key, values) => i18n.t(key, values ?? {});

/**
 * Migration views for the given applications. The query is independent of the
 * inventory: it is disabled (and reports `isLoading: false`) when there are no
 * applications, and its errors never block the application list.
 */
export const useFetchApplicationMigrations = (applicationIds: number[]) => {
  const { data, dataUpdatedAt, isFetching, isInitialLoading, error, refetch } =
    useQuery({
      queryKey: agenticKeys.list("applicationMigrations", {
        applicationIds: [...applicationIds].sort((a, b) => a - b),
      }),
      queryFn: () => getApplicationMigrations(applicationIds, translate),
      enabled: applicationIds.length > 0,
      retry: agenticRetry,
      keepPreviousData: true,
      refetchInterval: (migrations, query) =>
        pollThroughTransientErrors(query, migrationsPollInterval(migrations)),
    });
  return {
    migrations: data || {},
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
    /** When the views shown were read; undefined until a read succeeds. */
    lastUpdatedAt: dataUpdatedAt || undefined,
  };
};

/** Approves or rejects what an application's latest run waits for; refetches. */
export const useResolveApplicationMigrationRequestMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    (request: Parameters<typeof resolveApplicationMigrationRequest>[0]) =>
      resolveApplicationMigrationRequest(request, translate),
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
    (request: StartApplicationMigrationsRequest) =>
      startApplicationMigrations(request, translate),
    "startMigrations",
    onSuccess,
    onError
  );
