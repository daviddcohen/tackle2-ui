import { AxiosError } from "axios";

import {
  useUpdateApplicationSkillsMutation,
  useUpdateArchetypeSkillsMutation,
  useUpdateTargetProfileSkillsMutation,
} from "@app/queries/agentic";

import type { ManageSkillsTarget } from "./manage-skills-modal";

/**
 * Saves the whole set of skills attached to `target` with the mutation of
 * its scope. A target profile is written under its archetype.
 */
export const useSaveAttachedSkills = (
  target: ManageSkillsTarget,
  onSuccess: () => void,
  onError: (error: AxiosError) => void
) => {
  const archetypeMutation = useUpdateArchetypeSkillsMutation(
    onSuccess,
    onError
  );
  const targetProfileMutation = useUpdateTargetProfileSkillsMutation(
    onSuccess,
    onError
  );
  const applicationMutation = useUpdateApplicationSkillsMutation(
    onSuccess,
    onError
  );

  const save = (skillIds: string[]) => {
    const skills = skillIds.map((id) => ({ id }));
    switch (target.scope) {
      case "archetype":
        archetypeMutation.mutate({ archetypeId: target.id, skills });
        break;
      case "targetProfile":
        targetProfileMutation.mutate({
          archetypeId: target.archetype.id,
          targetProfileId: target.id,
          skills,
        });
        break;
      case "application":
        applicationMutation.mutate({ applicationId: target.id, skills });
        break;
    }
  };

  return {
    save,
    isSaving:
      archetypeMutation.isPending ||
      targetProfileMutation.isPending ||
      applicationMutation.isPending,
  };
};
