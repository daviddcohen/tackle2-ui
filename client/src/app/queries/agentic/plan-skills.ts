import { useQueries, useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";

import {
  EntityId,
  ResolvePlanSkillsRequest,
  ResolvePlanSkillsResponse,
  SkillsByStage,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { getSkillPlans, resolvePlanSkills } from "@app/api/rest/agentic";

import { agenticRetry } from "../retry";

import { agenticKeys } from "./keys";
import { AgenticListQueryOptions, isUsableId } from "./policy";

/**
 * The migration plans that resolve one Skill (server-derived), for the
 * skill page: the same resolution as `useResolvePlanSkills`, so a plan that
 * gets the Skill only through an agent's skill collection is listed too.
 * Invalidated by the writes that invalidate `planSkills`. Off while
 * `skillPlans` is (no Hub serves the route yet): nothing is requested and
 * the plans are unknown.
 */
export const useFetchSkillPlans = (skillId: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, error } = useQuery({
    queryKey: agenticKeys.detail("skillPlans", skillId ?? ""),
    queryFn: () => getSkillPlans(skillId ?? ""),
    enabled: capabilities.skillPlans && isUsableId(skillId),
    retry: agenticRetry,
  });
  return {
    skillPlans: data?.plans,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
  };
};

/**
 * The cache key of a resolve request: only what decides the resolved skills,
 * so editing a draft's description or instructions refetches nothing. Every
 * stage keeps its position, agent and name (the response is keyed by stage);
 * target profile and excluded skill ids are sorted and deduplicated;
 * applications are deduplicated in order, each with its target profile pick
 * (an empty list is none). The request itself is sent as given, with its
 * stages in stage order.
 */
export const normalizeResolvePlanSkillsRequest = (
  request: ResolvePlanSkillsRequest
): ResolvePlanSkillsRequest => {
  const uniqueSorted = <T extends EntityId | number>(ids: T[]): T[] =>
    [...new Set(ids)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    stages: request.stages.map((stage) => ({
      agent: { id: stage.agent.id },
      ...(stage.name != null ? { name: stage.name } : {}),
    })),
    // Absent and empty both mean no target profiles.
    ...(request.targetProfiles && request.targetProfiles.length > 0
      ? {
          targetProfiles: uniqueSorted(
            request.targetProfiles.map((profile) => profile.id)
          ).map((profileId) => ({ id: profileId })),
        }
      : {}),
    excludedSkills: uniqueSorted(
      (request.excludedSkills ?? []).map((skill) => skill.id)
    ).map((skillId) => ({ id: skillId })),
    // Applications keep their order: the server answers one every-stage
    // group per application, in request order (repeats dropped, the first
    // one's target profile kept). A target profile pick changes the answer.
    ...(request.applications && request.applications.length > 0
      ? {
          applications: request.applications
            .filter(
              (application, index, all) =>
                all.findIndex((other) => other.id === application.id) === index
            )
            .map(({ id, targetProfile }) => ({
              id,
              ...(targetProfile !== undefined
                ? {
                    targetProfile:
                      targetProfile === null ? null : { id: targetProfile.id },
                  }
                : {}),
            })),
        }
      : {}),
  };
};

/**
 * The Skills a draft Plan resolves to (server-derived), for the plan
 * wizard and plan pages. Disabled while `request` is undefined. A changed
 * draft is a new query, so `skillsByStage` is undefined (and the surfaces show
 * skeleton rows) until its result arrives; the previous draft's rows are not
 * kept. Does not poll (agent, skill, collection and plan writes invalidate
 * it).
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
 * The resolve query of one request. The key is the normalized request, so
 * drafts that resolve the same way share one entry; the body is the
 * request as given, in stage order.
 */
const resolvePlanSkillsQuery = (
  request: ResolvePlanSkillsRequest | undefined,
  enabled: boolean
) => ({
  queryKey: agenticKeys.list(
    "planSkills",
    request != null ? normalizeResolvePlanSkillsRequest(request) : undefined
  ),
  queryFn: () =>
    request != null
      ? resolvePlanSkills(request)
      : Promise.reject(new Error("No plan to resolve skills for.")),
  enabled: enabled && request != null,
  retry: agenticRetry,
});

/**
 * Only an answer with both groups counts. One object per response (cached
 * by response), so callers can tell a new resolution apart.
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

/**
 * `useResolvePlanSkills` for several requests at once (one per plan run the
 * Run migration plan dialog starts), in request order. Each result's
 * `skillsByStage` is one object per response.
 */
export const useResolvePlanSkillsList = (
  requests: (ResolvePlanSkillsRequest | undefined)[],
  { enabled = true }: AgenticListQueryOptions = {}
): PlanSkillsQuery[] => {
  const results = useQueries({
    queries: requests.map((request) =>
      resolvePlanSkillsQuery(request, enabled)
    ),
  });
  return results.map((result) => ({
    skillsByStage: skillsByStageOf(result.data),
    isAnswered: result.data != null,
    isFetching: result.isFetching,
    fetchError: result.error,
    refetch: result.refetch,
  }));
};

/** What the plan skill surfaces read from `useResolvePlanSkills`. */
export interface PlanSkillsQuery {
  /** What each stage gets; undefined until the draft resolves. */
  skillsByStage?: SkillsByStage;
  /** The server answered, with or without the per-stage groups. */
  isAnswered?: boolean;
  isFetching: boolean;
  fetchError: unknown;
  refetch: () => Promise<{ isError: boolean }>;
}

type PlanSkillsState = "loading" | "unavailable" | "error" | "ready";

/**
 * True when the server does not serve a resolve endpoint at all (404, or 501
 * Not Implemented): the state of a real backend without the plan skill
 * resolution. Retrying cannot help, so the surfaces say so instead of
 * offering a retry.
 */
export const isResolveEndpointMissing = (error: unknown) =>
  isAxiosError(error) &&
  (error.response?.status === 404 || error.response?.status === 501);

/**
 * Where a plan's skill resolution stands, one rule for the plan wizard and
 * plan Details. A changed draft (or an edited plan) has no rows until it
 * resolves (`useResolvePlanSkills` does not keep the previous draft's rows,
 * which can hold skills that no longer resolve, or out-of-date exclusions).
 * A retry after a failure is "loading" here; the wizard step keeps its alert
 * up while a retry it started runs. A server without the resolve endpoint is
 * "unavailable", not "error", and so is one that answers without the
 * per-stage groups: the surfaces have nothing to show.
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
    return isResolveEndpointMissing(fetchError) ? "unavailable" : "error";
  }
  if (skillsByStage != null) {
    return "ready";
  }
  return answered ? "unavailable" : "loading";
};
