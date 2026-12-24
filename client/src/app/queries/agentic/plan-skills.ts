import { useQueries, useQuery } from "@tanstack/react-query";
import { uniqBy } from "lodash-es";

import {
  EntityId,
  ResolvePlanSkillsRequest,
  ResolvePlanSkillsResponse,
  SkillsByStage,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import {
  getComposedPlanSkills,
  getComposedSkillPlans,
  getSkillPlans,
  resolvePlanSkills,
} from "@app/api/rest/agentic";

import { agenticRetry } from "../retry";

import { agenticKeys } from "./keys";
import { AgenticListQueryOptions, isUsableId } from "./policy";

export const useFetchSkillPlans = (skillId: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.detail("skillPlans", skillId ?? ""),
    queryFn: () =>
      capabilities.skillPlans
        ? getSkillPlans(skillId ?? "")
        : getComposedSkillPlans(skillId ?? ""),
    enabled: isUsableId(skillId),
    retry: agenticRetry,
  });
  return {
    skillPlans: data?.plans,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
  };
};

/**
 * The cache key of a resolve request. It holds only what decides the answer, so
 * that other edits to a draft read nothing again.
 */
export const normalizeResolvePlanSkillsRequest = (
  request: ResolvePlanSkillsRequest
): ResolvePlanSkillsRequest => {
  const uniqueSorted = <T extends EntityId | number>(ids: T[]): T[] =>
    [...new Set(ids)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    stages: request.stages.map((stage) => ({
      agent: { id: stage.agent.id },
      name: stage.name,
    })),
    targetProfiles: request.targetProfiles?.length
      ? uniqueSorted(request.targetProfiles.map((profile) => profile.id)).map(
          (profileId) => ({ id: profileId })
        )
      : undefined,
    excludedSkills: uniqueSorted(
      (request.excludedSkills ?? []).map((skill) => skill.id)
    ).map((skillId) => ({ id: skillId })),
    // The applications keep their order, because the answer has one group per
    // application in the order of the request.
    applications: request.applications?.length
      ? uniqBy(request.applications, "id").map(({ id, targetProfile }) => ({
          id,
          targetProfile: targetProfile && { id: targetProfile.id },
        }))
      : undefined,
  };
};

/**
 * The skills that a plan resolves to. A changed draft has no rows until its own
 * answer arrives, because the previous rows may hold skills that it no longer
 * gets.
 */
export const useResolvePlanSkills = (
  request: ResolvePlanSkillsRequest | undefined,
  { enabled = true }: AgenticListQueryOptions = {}
) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery(
    resolvePlanSkillsQuery(request, enabled)
  );
  const skillsByStage = skillsByStageOf(data);
  return {
    skillsByStage,
    isAnswered: data != null,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
  };
};

/**
 * The same as `useResolvePlanSkills` for several requests, in the order given.
 * An undefined request reads nothing.
 */
export const useResolvePlanSkillsList = (
  requests: readonly (ResolvePlanSkillsRequest | undefined)[],
  { enabled = true }: AgenticListQueryOptions = {}
) =>
  useQueries({
    queries: requests.map((request) =>
      resolvePlanSkillsQuery(request, enabled)
    ),
  }).map(({ data, isFetching, isInitialLoading, error, refetch }) => ({
    skillsByStage: skillsByStageOf(data),
    isAnswered: data != null,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
  }));

const resolvePlanSkillsQuery = (
  request: ResolvePlanSkillsRequest | undefined,
  enabled: boolean
) => ({
  // Without the route only the stages decide the answer, so a change to the
  // rest of the request reads nothing again.
  queryKey: agenticKeys.list(
    "planSkills",
    request == null
      ? undefined
      : normalizeResolvePlanSkillsRequest(
          capabilities.planSkillResolve ? request : { stages: request.stages }
        )
  ),
  queryFn: () => {
    if (request == null) {
      return Promise.reject(new Error("No plan to resolve skills for."));
    }
    return capabilities.planSkillResolve
      ? resolvePlanSkills(request)
      : getComposedPlanSkills(request);
  },
  enabled: enabled && request != null,
  retry: agenticRetry,
});

/**
 * This keeps one object per answer, so that a component can tell a new answer
 * from a new render.
 */
const skillsByStageCache = new WeakMap<object, SkillsByStage>();
const skillsByStageOf = (
  data: ResolvePlanSkillsResponse | undefined
): SkillsByStage | undefined => {
  if (data?.stages == null || data.everyStage == null) return undefined;
  const cached = skillsByStageCache.get(data);
  if (cached != null) return cached;
  const skillsByStage = { stages: data.stages, everyStage: data.everyStage };
  skillsByStageCache.set(data, skillsByStage);
  return skillsByStage;
};

export interface PlanSkillsQuery {
  /** Undefined until the draft resolves. */
  skillsByStage?: SkillsByStage;
  /** True once the server answered, with or without the skills by stage. */
  isAnswered?: boolean;
  isFetching: boolean;
  fetchError: unknown;
  refetch: () => Promise<{ isError: boolean }>;
}

type PlanSkillsState = "loading" | "unavailable" | "error" | "ready";

/**
 * An answer without the skills by stage is "unavailable" and not "error",
 * because reading it again cannot help.
 */
export const planSkillsState = ({
  skillsByStage,
  isAnswered = false,
  isFetching,
  fetchError,
}: PlanSkillsQuery): PlanSkillsState => {
  const answered = isAnswered || skillsByStage != null;
  if (isFetching && (!answered || fetchError != null)) {
    return "loading";
  }
  if (fetchError != null) {
    return "error";
  }
  if (skillsByStage != null) {
    return "ready";
  }
  return answered ? "unavailable" : "loading";
};
