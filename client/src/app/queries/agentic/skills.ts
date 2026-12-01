import { useQuery } from "@tanstack/react-query";

import { EntityId, Skill } from "@app/agentic";
import {
  createSkill,
  deleteSkill,
  getAgentSkillUses,
  getSkillById,
  getSkills,
  updateApplicationSkills,
  updateArchetypeSkills,
  updateSkill,
  updateSkillCollectionMemberships,
  updateTargetProfileSkills,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";
import {
  AgenticListQueryOptions,
  OnError,
  isUsableId,
  readinessPollInterval,
} from "./policy";

export const useFetchSkills = ({
  enabled = true,
}: AgenticListQueryOptions = {}) => {
  const { data, isFetching, isInitialLoading, isSuccess, error, refetch } =
    useQuery({
      queryKey: agenticKeys.list("skills"),
      queryFn: getSkills,
      enabled,
      retry: agenticRetry,
      refetchInterval: (skills, query) =>
        pollThroughTransientErrors(query, readinessPollInterval(skills)),
    });
  return {
    skills: data || [],
    isFetching,
    isLoading: isInitialLoading,
    isSuccess,
    fetchError: error,
    refetch,
  };
};

/**
 * The skills and skill collections every Agent names, including the Agents
 * the Agents list leaves out: the delete checks and the edit warnings of
 * skills and collections.
 * `agentSkillUses` is undefined until read, and while the read fails.
 */
export const useFetchAgentSkillUses = () => {
  const { data, isInitialLoading, error } = useQuery({
    queryKey: agenticKeys.list("agents", "skillUses"),
    queryFn: getAgentSkillUses,
    retry: agenticRetry,
  });
  return {
    agentSkillUses: error != null ? undefined : data,
    isLoading: isInitialLoading,
    fetchError: error,
  };
};

/** Shared by the detail hook and the breadcrumbs: one cache entry. */
export const skillDetailQuery = (id: EntityId | undefined) => ({
  queryKey: agenticKeys.detail("skills", id ?? ""),
  queryFn: () => getSkillById(id ?? ""),
  enabled: isUsableId(id),
  retry: agenticRetry,
});

export const useFetchSkillById = (id: EntityId | undefined) => {
  const { data, isFetching, isInitialLoading, error, refetch } = useQuery({
    ...skillDetailQuery(id),
    refetchInterval: (skill, query) =>
      pollThroughTransientErrors(query, readinessPollInterval([skill])),
  });
  return {
    skill: data,
    isFetching,
    isLoading: isInitialLoading,
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

export const useCreateSkillMutation = (
  onSuccess: (skill: Skill) => void,
  onError: OnError
) => useAgenticMutation(createSkill, "skill", onSuccess, onError);

export const useUpdateSkillMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateSkill, "skill", onSuccess, onError);

export const useDeleteSkillMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteSkill,
    "skill",
    onSuccess,
    onError,
    (queryClient, _data, skillId) =>
      queryClient.removeQueries({
        queryKey: agenticKeys.detail("skills", skillId),
      })
  );

/**
 * Replaces the Skills associated directly with an archetype, a target profile
 * or an application (the same rows the skill form edits), so it invalidates
 * like a Skill write.
 */
export const useUpdateArchetypeSkillsMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateArchetypeSkills, "skill", onSuccess, onError);

export const useUpdateTargetProfileSkillsMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateTargetProfileSkills, "skill", onSuccess, onError);

export const useUpdateApplicationSkillsMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateApplicationSkills, "skill", onSuccess, onError);

/** Sets the collections a Skill belongs to: a write to those collections. */
export const useUpdateSkillCollectionMembershipsMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    updateSkillCollectionMemberships,
    "skillCollection",
    onSuccess,
    onError
  );
