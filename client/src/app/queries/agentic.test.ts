import { QueryClient } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";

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
  MUTATION_EFFECTS,
  agenticKeys,
  agenticRetry,
  invalidateAgentic,
  isNotFoundError,
  isUsableId,
  normalizeResolvePlanSkillsRequest,
  planSkillsState,
  useUpdateApplicationSkillsMutation,
  useUpdateArchetypeSkillsMutation,
  useUpdateSkillCollectionAgentsMutation,
  useUpdateSkillCollectionMembershipsMutation,
  useUpdateTargetProfileSkillsMutation,
} from "./agentic";

const axiosError = (status: number) =>
  new AxiosError("failed", String(status), undefined, undefined, {
    status,
    statusText: "",
    data: {},
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe("agentic query policy", () => {
  it("only enables detail queries for usable ids", () => {
    expect(isUsableId("2")).toBe(true);
    expect(isUsableId("java-ee-to-quarkus")).toBe(true);
    [undefined, null, "", " ", "NaN", "undefined", "null"].forEach((id) =>
      expect(isUsableId(id)).toBe(false)
    );
  });

  it("never retries a 4xx and retries a 5xx once", () => {
    expect(agenticRetry(0, axiosError(404))).toBe(false);
    expect(agenticRetry(0, axiosError(409))).toBe(false);
    expect(agenticRetry(0, axiosError(503))).toBe(true);
    expect(agenticRetry(1, axiosError(503))).toBe(false);
  });

  it("tells not-found apart from other errors", () => {
    expect(isNotFoundError(axiosError(404))).toBe(true);
    expect(isNotFoundError(axiosError(503))).toBe(false);
    expect(isNotFoundError(new Error("x"))).toBe(false);
  });
});

describe("invalidation matrix", () => {
  const groups: AgenticQueryGroup[] = [
    "skills",
    "skillCollections",
    "models",
    "providers",
    "availableModels",
    "agents",
    "agentTestRuns",
    "plans",
    "planSkills",
    "skillPlans",
    "planRuns",
    "applicationMigrations",
    "executionPolicy",
    "agentRunObservability",
  ];

  const seed = () => {
    const client = new QueryClient();
    groups.forEach((group) => {
      client.setQueryData(agenticKeys.list(group), []);
      client.setQueryData(agenticKeys.detail(group, "1"), {});
    });
    return client;
  };

  const invalidated = (client: QueryClient) =>
    groups.filter(
      (group) =>
        client.getQueryState(agenticKeys.list(group))?.isInvalidated &&
        client.getQueryState(agenticKeys.detail(group, "1"))?.isInvalidated
    );

  it.each(Object.keys(MUTATION_EFFECTS) as (keyof typeof MUTATION_EFFECTS)[])(
    "%s invalidates exactly its dependent groups (lists and details)",
    async (kind) => {
      const client = seed();
      await invalidateAgentic(client, kind);
      expect(invalidated(client).sort()).toEqual(
        [...MUTATION_EFFECTS[kind]].sort()
      );
    }
  );

  it("refreshes everything a Skill write can change", () => {
    expect(MUTATION_EFFECTS.skill).toEqual(
      expect.arrayContaining([
        "skills",
        "skillCollections",
        "agents",
        "plans",
        "applicationMigrations",
      ])
    );
    expect(MUTATION_EFFECTS.agent).toContain("skills");
    expect(MUTATION_EFFECTS.startMigrations).toContain("planRuns");
    expect(MUTATION_EFFECTS.runDecision).toContain("applicationMigrations");
    expect(MUTATION_EFFECTS.agentTestRun).toContain("agentTestRuns");
    expect(MUTATION_EFFECTS.runDecision).toContain("agentRunObservability");
    expect(MUTATION_EFFECTS.startMigrations).toContain("agentRunObservability");
  });
});

describe("plan skill resolution key", () => {
  it("gives equivalent drafts one key, keeps every stage in order and ignores fields that do not resolve skills", () => {
    const draft = {
      name: "Draft",
      description: "",
      stages: [
        {
          name: "Migrate",
          agent: { id: "2" },
          instructions: "",
          requiresApproval: false,
        },
        {
          name: "Plan",
          agent: { id: "1" },
          instructions: "Read the code",
          requiresApproval: true,
        },
        {
          name: "Again",
          agent: { id: "2" },
          instructions: "",
          requiresApproval: false,
        },
      ],
      targetProfiles: [{ id: 32 }, { id: 31 }],
      excludedSkills: [{ id: "9" }, { id: "13" }, { id: "9" }],
    };
    const normalized = {
      stages: [
        { agent: { id: "2" }, name: "Migrate" },
        { agent: { id: "1" }, name: "Plan" },
        { agent: { id: "2" }, name: "Again" },
      ],
      targetProfiles: [{ id: 31 }, { id: 32 }],
      excludedSkills: [{ id: "13" }, { id: "9" }],
    };
    expect(normalizeResolvePlanSkillsRequest(draft)).toEqual(normalized);
    expect(
      normalizeResolvePlanSkillsRequest({
        stages: [
          { agent: { id: "2" }, name: "Migrate" },
          { agent: { id: "1" }, name: "Plan" },
          { agent: { id: "2" }, name: "Again" },
        ],
        targetProfiles: [{ id: 32 }, { id: 31 }, { id: 31 }],
        excludedSkills: [{ id: "9" }, { id: "13" }],
      })
    ).toEqual(normalized);
    // The response is keyed by stage: reordered or fewer stages, a renamed
    // stage or other applications are another key.
    expect(
      normalizeResolvePlanSkillsRequest({
        ...draft,
        stages: [draft.stages[1], draft.stages[0], draft.stages[2]],
      })
    ).not.toEqual(normalized);
    expect(
      normalizeResolvePlanSkillsRequest({
        ...draft,
        stages: draft.stages.slice(0, 2),
      })
    ).not.toEqual(normalized);
    expect(
      normalizeResolvePlanSkillsRequest({
        ...draft,
        stages: [
          { ...draft.stages[0], name: "Renamed" },
          ...draft.stages.slice(1),
        ],
      })
    ).not.toEqual(normalized);
    expect(
      normalizeResolvePlanSkillsRequest({
        stages: [],
        applications: [{ id: 3 }, { id: 1 }, { id: 3 }],
      })
    ).toEqual({
      stages: [],
      excludedSkills: [],
      applications: [{ id: 3 }, { id: 1 }],
    });
    // A target profile pick is part of the key: absent, none and a profile
    // are three answers.
    expect(
      normalizeResolvePlanSkillsRequest({
        stages: [],
        applications: [
          { id: 3, targetProfile: { id: 11 } },
          { id: 1, targetProfile: null },
          { id: 2 },
          { id: 3, targetProfile: { id: 12 } },
        ],
      })
    ).toEqual({
      stages: [],
      excludedSkills: [],
      applications: [
        { id: 3, targetProfile: { id: 11 } },
        { id: 1, targetProfile: null },
        { id: 2 },
      ],
    });
    expect(
      normalizeResolvePlanSkillsRequest({ stages: [], applications: [] })
    ).toEqual({ stages: [], excludedSkills: [] });
    expect(normalizeResolvePlanSkillsRequest({ stages: [] })).toEqual({
      stages: [],
      excludedSkills: [],
    });
    // No target profiles, absent or empty, is one key.
    expect(
      normalizeResolvePlanSkillsRequest({ stages: [], targetProfiles: [] })
    ).toEqual({ stages: [], excludedSkills: [] });
  });

  it("refreshes resolved plan skills after agent, skill, collection and plan writes", () => {
    (["agent", "skill", "skillCollection", "plan"] as const).forEach((kind) =>
      expect(MUTATION_EFFECTS[kind]).toContain("planSkills")
    );
  });

  it("refreshes a skill's plans after every write that refreshes plan skills", () => {
    Object.values(MUTATION_EFFECTS).forEach((groups) =>
      expect((groups as readonly string[]).includes("skillPlans")).toBe(
        (groups as readonly string[]).includes("planSkills")
      )
    );
  });
});

describe("plan skill resolution state", () => {
  const settled = (fetchError: unknown) =>
    planSkillsState({
      isFetching: false,
      fetchError,
      refetch: () => Promise.resolve({ isError: true }),
    });

  it("reads a missing resolve endpoint as unavailable, other failures as errors", () => {
    expect(settled(axiosError(404))).toBe("unavailable");
    expect(settled(axiosError(501))).toBe("unavailable");
    expect(settled(axiosError(500))).toBe("error");
    expect(settled(axiosError(503))).toBe("error");
    expect(settled(axiosError(400))).toBe("error");
    expect(settled(new Error("Network Error"))).toBe("error");
  });

  it("is ready once the stages resolve, loading until then", () => {
    const query = {
      isFetching: false,
      fetchError: null,
      refetch: () => Promise.resolve({ isError: false }),
    };
    expect(
      planSkillsState({
        ...query,
        skillsByStage: { stages: [], everyStage: [] },
      })
    ).toBe("ready");
    expect(planSkillsState(query)).toBe("loading");
  });

  it("keeps resolved stages ready while they refetch, even without isAnswered", () => {
    // Rows in hand are an answer: a background refetch does not hide them.
    expect(
      planSkillsState({
        isFetching: true,
        fetchError: null,
        refetch: () => Promise.resolve({ isError: false }),
        skillsByStage: { stages: [], everyStage: [] },
      })
    ).toBe("ready");
  });

  it("reads an answer without the per-stage groups as unavailable", () => {
    // The surfaces show skills by stage; an answer without them cannot.
    expect(
      planSkillsState({
        isFetching: false,
        fetchError: null,
        refetch: () => Promise.resolve({ isError: false }),
        isAnswered: true,
      })
    ).toBe("unavailable");
  });
});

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
