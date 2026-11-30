import { QueryClient } from "@tanstack/react-query";

import {
  AgenticError,
  agenticError,
  defaultReply,
  recordAgenticWrites,
} from "@app/test-config/agentic-stubs";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  AgenticQueryGroup,
  agenticKeys,
  useUpdateApplicationSkillsMutation,
  useUpdateArchetypeSkillsMutation,
  useUpdateSkillCollectionAgentsMutation,
  useUpdateSkillCollectionMembershipsMutation,
  useUpdateTargetProfileSkillsMutation,
} from ".";

describe("association writes", () => {
  // A fan-out that fails part way may have written some objects already, so
  // these hooks refresh on error too.
  const onSuccess = jest.fn();
  const onError = jest.fn();
  beforeEach(() => jest.clearAllMocks());

  const hooks = {
    useArchetypeSkillsWrite: () => {
      const mutation = useUpdateArchetypeSkillsMutation(onSuccess, onError);
      return () => mutation.mutate({ archetypeId: 1, skills: [] });
    },
    useTargetProfileSkillsWrite: () => {
      const mutation = useUpdateTargetProfileSkillsMutation(onSuccess, onError);
      return () =>
        mutation.mutate({ archetypeId: 1, targetProfileId: 1, skills: [] });
    },
    useApplicationSkillsWrite: () => {
      const mutation = useUpdateApplicationSkillsMutation(onSuccess, onError);
      return () => mutation.mutate({ applicationId: 1, skills: [] });
    },
    useSkillCollectionMembershipsWrite: () => {
      const mutation = useUpdateSkillCollectionMembershipsMutation(
        onSuccess,
        onError
      );
      return () => mutation.mutate({ skillId: "1", collections: [] });
    },
    useSkillCollectionAgentsWrite: () => {
      const mutation = useUpdateSkillCollectionAgentsMutation(
        onSuccess,
        onError
      );
      return () => mutation.mutate({ collectionId: "1", agents: [] });
    },
  };

  /** What each hook writes, as the app passes it to the API. */
  const hookPayloads: Record<keyof typeof hooks, unknown> = {
    useArchetypeSkillsWrite: { archetypeId: 1, skills: [] },
    useTargetProfileSkillsWrite: {
      archetypeId: 1,
      targetProfileId: 1,
      skills: [],
    },
    useApplicationSkillsWrite: { applicationId: 1, skills: [] },
    useSkillCollectionMembershipsWrite: { skillId: "1", collections: [] },
    useSkillCollectionAgentsWrite: { collectionId: "1", agents: [] },
  };

  /** Records the write a hook sends, answered with `reply`. */
  const recordHookWrite = (
    name: keyof typeof hooks,
    reply: typeof defaultReply | AgenticError
  ): unknown[] => {
    switch (name) {
      case "useArchetypeSkillsWrite":
        return recordAgenticWrites(server, "skillAssociations", {
          archetype: reply,
        }).archetype;
      case "useTargetProfileSkillsWrite":
        return recordAgenticWrites(server, "skillAssociations", {
          targetProfile: reply,
        }).targetProfile;
      case "useApplicationSkillsWrite":
        return recordAgenticWrites(server, "skillAssociations", {
          application: reply,
        }).application;
      case "useSkillCollectionMembershipsWrite":
        return recordAgenticWrites(server, "skills", { setCollections: reply })
          .setCollections;
      case "useSkillCollectionAgentsWrite":
        return recordAgenticWrites(server, "skillCollections", {
          setAgents: reply,
        }).setAgents;
    }
  };

  it.each(Object.keys(hooks) as (keyof typeof hooks)[])(
    "%s refreshes skills, collections and agents after a failed write",
    async (name) => {
      const writes = recordHookWrite(
        name,
        agenticError(500, "Partly written.")
      );
      const queryClient = new QueryClient();
      const groups: AgenticQueryGroup[] = [
        "skills",
        "skillCollections",
        "agents",
      ];
      groups.forEach((group) =>
        queryClient.setQueryData(agenticKeys.list(group), [])
      );
      const { result } = renderHook(hooks[name], { queryClient });

      act(() => result.current());

      await waitFor(() => expect(onError).toHaveBeenCalled());
      expect(onSuccess).not.toHaveBeenCalled();
      expect(writes).toEqual([hookPayloads[name]]);
      await waitFor(() =>
        groups.forEach((group) =>
          expect(
            queryClient.getQueryState(agenticKeys.list(group))?.isInvalidated
          ).toBe(true)
        )
      );
    }
  );

  it.each(Object.keys(hooks) as (keyof typeof hooks)[])(
    "%s refreshes the plan skill review and the application views",
    async (name) => {
      const writes = recordHookWrite(name, defaultReply);
      const queryClient = new QueryClient();
      // What the wizard's Skills step, the plan and skill pages, and the
      // application tabs and run dialog read.
      const groups: AgenticQueryGroup[] = [
        "planSkills",
        "skillPlans",
        "applicationMigrations",
      ];
      groups.forEach((group) =>
        queryClient.setQueryData(agenticKeys.list(group), [])
      );
      const { result } = renderHook(hooks[name], { queryClient });

      act(() => result.current());

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(writes).toEqual([hookPayloads[name]]);
      await waitFor(() =>
        groups.forEach((group) =>
          expect(
            queryClient.getQueryState(agenticKeys.list(group))?.isInvalidated
          ).toBe(true)
        )
      );
    }
  );
});
