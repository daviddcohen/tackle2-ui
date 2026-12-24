import { useQuery } from "@tanstack/react-query";

import { EntityId, Skill } from "@app/agentic";
import {
  changeSkillAttachments,
  createSkill,
  deleteSkill,
  getSkillById,
  getSkills,
  updateApplicationSkills,
  updateArchetypeSkills,
  updateSkill,
  updateTargetProfileSkills,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { dropDeleted, forgetRows } from "./cached-rows";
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

export const useFetchSkillById = (id: EntityId | undefined) => {
  const { data, isFetching, isLoading, error, refetch } = useQuery({
    queryKey: agenticKeys.detail("skills", id ?? ""),
    queryFn: () => getSkillById(id ?? ""),
    enabled: isUsableId(id),
    retry: agenticRetry,
    refetchInterval: (skill, query) =>
      pollThroughTransientErrors(query, readinessPollInterval([skill])),
  });
  return {
    skill: data,
    isFetching,
    // Also while the first read is paused (offline).
    isLoading: isLoading && isUsableId(id),
    fetchError: error,
    isNotFound: isNotFoundError(error),
    refetch,
  };
};

export const useCreateSkillMutation = (
  onSuccess: (skill: Skill) => void,
  onError: OnError
) => useAgenticMutation(createSkill, onSuccess, onError);

export const useUpdateSkillMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateSkill, onSuccess, onError);

export const useDeleteSkillMutation = (
  onSuccess: () => void,
  onError: OnError
) =>
  useAgenticMutation(
    deleteSkill,
    onSuccess,
    onError,
    (queryClient, _data, skillId) => dropDeleted(queryClient, "skills", skillId)
  );

export const useUpdateArchetypeSkillsMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateArchetypeSkills, onSuccess, onError);

export const useUpdateTargetProfileSkillsMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateTargetProfileSkills, onSuccess, onError);

export const useUpdateApplicationSkillsMutation = (
  onSuccess: () => void,
  onError: OnError
) => useAgenticMutation(updateApplicationSkills, onSuccess, onError);

/**
 * A partial failure is not an error: it resolves with the owners done and
 * failed.
 */
export const useChangeSkillAttachmentsMutation = () =>
  useAgenticMutation(
    changeSkillAttachments,
    undefined,
    undefined,
    (queryClient, { done }) => {
      // Agents and collections hold their skills themselves.
      if (done.some(({ type }) => type === "agent")) {
        forgetRows(queryClient, "agents");
      }
      if (done.some(({ type }) => type === "skillCollection")) {
        forgetRows(queryClient, "skillCollections");
      }
    }
  );
