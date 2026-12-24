import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { EntityId, MigrationPath, MigrationPlan } from "@app/agentic";
import {
  assignPlanToTargetProfile,
  createMigrationPlan,
  deleteMigrationPlan,
  getMigrationPlanById,
  getMigrationPlans,
  getPlanAgentUses,
  unassignPlanFromTargetProfile,
  updateMigrationPlan,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { translate } from "./application-migrations";
import { dropDeleted, nameFrom, putSaved } from "./cached-rows";
import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import { useFetchPlanRuns } from "./plan-runs";
import {
  AgenticListQueryOptions,
  OnError,
  isUsableId,
  readinessPollInterval,
} from "./policy";

/**
 * `withRunCounts` reads every workflow run, so only the plans list asks for it.
 * `withUnlisted` adds the plans applied with kubectl or GitOps, and it is read
 * afresh each time because a kept list would lack a plan made since.
 */
export const useFetchMigrationPlans = ({
  enabled = true,
  withRunCounts = false,
  withUnlisted = false,
}: AgenticListQueryOptions & {
  withRunCounts?: boolean;
  withUnlisted?: boolean;
} = {}) => {
  const {
    data,
    isFetching,
    isInitialLoading,
    isSuccess,
    isRefetchError,
    error,
    refetch,
  } = useQuery({
    queryKey: agenticKeys.list(
      "plans",
      withRunCounts || withUnlisted
        ? { runCounts: withRunCounts, unlisted: withUnlisted }
        : undefined
    ),
    queryFn: () =>
      getMigrationPlans(translate, {
        runCounts: withRunCounts,
        unlisted: withUnlisted,
      }),
    enabled,
    ...(withUnlisted ? { cacheTime: 0 } : {}),
    retry: agenticRetry,
    refetchInterval: (plans, query) =>
      pollThroughTransientErrors(query, readinessPollInterval(plans)),
  });
  return {
    migrationPlans: data || [],
    isFetching,
    isLoading: isInitialLoading,
    isSuccess,
    fetchError: error,
    /** The last refresh failed, and the list read before is still there. */
    isRefetchError,
    refetch,
  };
};

/**
 * The agents that every plan names, also the plans that the plans list leaves
 * out.
 */
export const useFetchPlanAgentUses = () => {
  const { data, isSuccess, error } = useQuery({
    queryKey: agenticKeys.list("plans", "agentUses"),
    queryFn: getPlanAgentUses,
    retry: agenticRetry,
  });
  return {
    planAgentUses: data || [],
    isSuccess,
    fetchError: error,
  };
};

/**
 * The plan shows before its runs are read: `runCount` is undefined until then.
 */
export const useFetchMigrationPlanById = (id: EntityId | undefined) => {
  const { data, isFetching, isLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.detail("plans", id ?? ""),
    queryFn: () => getMigrationPlanById(id ?? "", translate),
    enabled: isUsableId(id),
    retry: agenticRetry,
    refetchInterval: (plan, query) =>
      pollThroughTransientErrors(query, readinessPollInterval([plan])),
  });
  const runs = useFetchPlanRuns({ planId: id, enabled: isUsableId(id) });
  const runCount =
    runs.isLoading || runs.fetchError != null
      ? undefined
      : runs.planRuns.length;
  const migrationPlan = useMemo(
    () => (data != null && runCount != null ? { ...data, runCount } : data),
    [data, runCount]
  );
  return {
    migrationPlan,
    isFetching,
    // A first read that waits because the browser is offline counts as loading
    // too.
    isLoading: isLoading && isUsableId(id),
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

export const useCreateMigrationPlanMutation = (
  onSuccess: (plan: MigrationPlan) => void,
  onError: OnError
) => useAgenticMutation(createMigrationPlan, onSuccess, onError);

export const useUpdateMigrationPlanMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    updateMigrationPlan,
    onSuccess,
    onError,
    (queryClient, saved) =>
      putSaved<MigrationPlan>(queryClient, "plans", saved.id, (row) => {
        const agentName = nameFrom(
          queryClient,
          "agents",
          row.stages.map(({ agent }) => agent)
        );
        const skillName = nameFrom(queryClient, "skills", row.excludedSkills);
        return {
          ...saved,
          // The answer to a save lacks what a read of the plan joins, so these
          // stay as they were.
          migrationPaths: row.migrationPaths,
          applicationImpact: row.applicationImpact,
          runCount: row.runCount,
          stages: saved.stages.map((stage) => ({
            ...stage,
            agent: agentName(stage.agent),
          })),
          excludedSkills: saved.excludedSkills?.map(skillName),
        };
      })
  );

export const useDeleteMigrationPlanMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteMigrationPlan,
    onSuccess,
    onError,
    (queryClient, _data, planId) => dropDeleted(queryClient, "plans", planId)
  );

export const useAssignPlanToTargetProfileMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(assignPlanToTargetProfile, onSuccess, onError);

export const useUnassignPlanFromTargetProfileMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(unassignPlanFromTargetProfile, onSuccess, onError);

/** Makes a target profile use `planId`, or no longer use it (`removes`). */
export interface TargetProfilePlanWrite {
  path: MigrationPath;
  planId: EntityId;
  removes?: boolean;
}

/**
 * Writes one target profile at a time, because two writes to the same archetype
 * at once could undo each other. The result is the writes that failed: one
 * failure leaves the others done.
 */
export const useWriteTargetProfilePlansMutation = (
  onSuccess: (failures: TargetProfilePlanWrite[]) => void
) =>
  useAgenticMutation(
    async (writes: TargetProfilePlanWrite[]) => {
      const failures: TargetProfilePlanWrite[] = [];
      for (const write of writes) {
        const { path, planId, removes } = write;
        const ids = {
          archetypeId: path.archetype.id,
          targetProfileId: path.targetProfile.id,
          planId,
        };
        try {
          await (removes
            ? unassignPlanFromTargetProfile(ids)
            : assignPlanToTargetProfile(ids));
        } catch (error) {
          // A removal that finds no profile is no failure: the profile is gone,
          // so it no longer uses the plan.
          if (!(removes && isNotFoundError(error))) failures.push(write);
        }
      }
      return failures;
    },
    onSuccess,
    undefined,
    (queryClient, failures, writes) => {
      // An edit opened before the next read must know the plan's new target
      // profiles: it drops the excluded skills that no stage gets.
      for (const write of writes) {
        if (failures.includes(write)) continue;
        const { path, planId, removes } = write;
        putSaved<MigrationPlan>(queryClient, "plans", planId, (row) => {
          const others = (row.migrationPaths ?? []).filter(
            ({ targetProfile }) => targetProfile.id !== path.targetProfile.id
          );
          return {
            ...row,
            migrationPaths: removes ? others : [...others, path],
          };
        });
      }
    }
  );
