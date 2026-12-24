import * as React from "react";

import { ApplicationMigrationView } from "@app/agentic";
import { Application, Ref } from "@app/api/models";
import {
  useFetchApplicationMigrations,
  useFetchMigrationPlans,
  useFetchPlanRuns,
} from "@app/queries/agentic";
import { useFetchApplications } from "@app/queries/applications";
import { useFetchIdentities } from "@app/queries/identities";
import { universalComparator } from "@app/utils/utils";

import { repositoryKey } from "./run-branch";
import { BranchRun } from "./run-rows";

/**
 * What the Run migration plan dialog reads: the records of `applications`
 * (undefined: every application of the inventory), their migration views, the
 * identities, the plans and the plan runs. Where the dialog is given its plans
 * (`isPlanGiven`), those applied with kubectl count too.
 */
export const useRunCandidates = (
  applications: Ref[] | undefined,
  { isPlanGiven = false }: { isPlanGiven?: boolean } = {}
) => {
  const inventory = useFetchApplications(false);
  const identities = useFetchIdentities();
  const plansQuery = useFetchMigrationPlans({ withUnlisted: isPlanGiven });
  const { migrationPlans } = plansQuery;
  const plans = React.useMemo(
    () =>
      [...migrationPlans].sort((a, b) => universalComparator(a.name, b.name)),
    [migrationPlans]
  );
  const runsQuery = useFetchPlanRuns();
  const ids =
    applications != null
      ? new Set(applications.map(({ id }) => id))
      : undefined;
  const records: Application[] = inventory.data.filter(
    ({ id }) => id != null && (ids == null || ids.has(id))
  );
  const migrationsQuery = useFetchApplicationMigrations(
    records.flatMap(({ id }) => (id != null ? [id] : [])),
    { all: applications == null }
  );
  const repositoryOf = new Map(
    inventory.data.map(({ id, repository }) => [
      id,
      repositoryKey(repository?.url),
    ])
  );
  const repositoryApplications = new Map<string, Ref[]>();
  inventory.data.forEach(({ id, name }) => {
    const key = repositoryOf.get(id);
    if (id == null || key == null) return;
    repositoryApplications.set(key, [
      ...(repositoryApplications.get(key) ?? []),
      { id, name },
    ]);
  });
  const runs = runsQuery.planRuns.flatMap(
    ({ name, application, status, targetBranch, startLabel }): BranchRun[] =>
      application == null
        ? []
        : [
            {
              name,
              application: { id: application.id, name: application.name },
              repository: repositoryOf.get(application.id),
              branch: targetBranch ?? "",
              startLabel,
              status,
            },
          ]
  );
  const migrations: Partial<Record<number, ApplicationMigrationView>> =
    migrationsQuery.migrations;
  // Without the inventory or the plans there is nothing to start, and without
  // the plan runs nothing to check a branch against. A failed refresh keeps
  // what was read already; it still counts.
  const failedReads = [
    {
      error: inventory.error,
      isKept: inventory.data.length > 0,
      refetch: inventory.refetch,
    },
    {
      error: plansQuery.fetchError,
      isKept: plansQuery.isRefetchError,
      refetch: plansQuery.refetch,
    },
    {
      error: runsQuery.fetchError,
      isKept: runsQuery.isRefetchError,
      refetch: runsQuery.refetch,
    },
    {
      error: migrationsQuery.fetchError,
      isKept: migrationsQuery.hasMigrations,
      refetch: migrationsQuery.refetch,
    },
  ].filter(({ error, isKept }) => error != null && !isKept);
  return {
    applications: records,
    // Unreadable identities (no access): only a linked credential counts.
    identities:
      identities.fetchError == null ? identities.identities : undefined,
    plans,
    /** Every application of the inventory, by repository key. */
    repositoryApplications,
    runs,
    migrationOf: (applicationId: number) => migrations[applicationId],
    /** The target profile the application's latest run used, when recorded. */
    latestTargetProfileOf: (applicationId: number) => {
      const latest = migrations[applicationId]?.planRun;
      return latest == null
        ? undefined
        : (runsQuery.planRuns.find(({ name }) => name === latest.name)
            ?.targetProfile?.id ?? undefined);
    },
    /**
     * No read of the runs or migrations is in flight. Until then a run that
     * has ended can still show as in progress, from the cache.
     */
    isSettled: !runsQuery.isFetching && !migrationsQuery.isFetching,
    isLoading:
      inventory.isLoading ||
      identities.isFetching ||
      plansQuery.isLoading ||
      runsQuery.isLoading ||
      migrationsQuery.isLoading,
    isError: failedReads.length > 0,
    error: failedReads[0]?.error,
    /** Reads again what failed. */
    retry: () => failedReads.forEach(({ refetch }) => void refetch()),
  };
};
