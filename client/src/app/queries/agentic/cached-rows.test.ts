import { QueryClient } from "@tanstack/react-query";
import { HttpResponse, http } from "msw/http";

import { Agent, MigrationPlan, ModelProjection, Skill } from "@app/agentic";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stopListReads,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  useDeleteAgentMutation,
  useFetchAgentById,
  useFetchAgents,
  useUpdateAgentMutation,
} from "./agents";
import { agenticKeys } from "./keys";
import { useFetchModels, useUpdateModelMutation } from "./models";
import {
  useFetchMigrationPlans,
  useUpdateMigrationPlanMutation,
  useWriteTargetProfilePlansMutation,
} from "./plans";
import {
  useFetchSkillCollections,
  useUpdateSkillCollectionAgentsMutation,
} from "./skill-collections";
import { useChangeSkillAttachmentsMutation } from "./skills";

const anthropic = {
  id: "p1",
  name: "Anthropic Production",
  providerType: "anthropic",
  endpoint: "https://api.anthropic.com",
  verificationStatus: "verified" as const,
};

const agent: Agent = {
  id: "a1",
  name: "Code Migrator",
  description: "",
  model: { id: "m1", name: "Claude" },
  skills: [],
  prompt: "Old prompt.",
  capabilities: [],
  parameters: [],
  readiness: { ready: false, message: 'Gateway "m1" is not Ready' },
};

const claude: ModelProjection = {
  id: "m1",
  name: "Claude",
  provider: { id: "p1", name: "Anthropic Production" },
  model: "claude",
  contextWindow: 200000,
  endpoint: "https://api.anthropic.com",
  verificationStatus: "verified",
  isOrganizationDefault: true,
};

const plan: MigrationPlan = {
  id: "plan",
  name: "Java EE to Quarkus",
  description: "",
  stages: [
    {
      id: "migrate",
      name: "Migrate",
      agent: { id: "a1", name: "Code Migrator" },
      instructions: "",
      requiresApproval: false,
      order: 1,
    },
  ],
  migrationPaths: [
    {
      archetype: { id: 1, name: "Java EE" },
      targetProfile: { id: 11, name: "Quarkus 3.x" },
    },
  ],
  applicationImpact: {
    matching: 1,
    applications: [{ id: 3, name: "Billing" }],
  },
  runCount: 0,
};

const ignore = () => {};

// The list is refused after each write: what the hooks give is what the
// write left.
describe("the rows after a write, while the next read of the list fails", () => {
  it("shows a saved agent's new values in the list and on its page when the next read fails", async () => {
    stubAgentic(server, {
      agents: [agent],
      models: [claude, { ...claude, id: "m2", name: "Granite" }],
    });
    recordAgenticWrites(server, "agents", { update: defaultReply });
    const { result } = renderHook(() => ({
      agents: useFetchAgents(),
      open: useFetchAgentById("a1"),
      models: useFetchModels(),
      update: useUpdateAgentMutation(ignore, ignore),
    }));
    await waitFor(() => {
      expect(result.current.agents.agents[0]?.readiness?.ready).toBe(false);
      expect(result.current.open.agent?.prompt).toBe("Old prompt.");
      expect(result.current.models.isSuccess).toBe(true);
    });

    stopListReads(server, "/hub/agentic/agents", "failed");
    // The save reads the agent first; its page's own next read is refused.
    let reads = 0;
    server.use(
      http.get("/hub/agentic/agents/a1", () =>
        ++reads > 1 ? new HttpResponse(null, { status: 403 }) : undefined
      )
    );
    act(() =>
      result.current.update.mutate({
        id: "a1",
        model: { id: "m2" },
        skills: { add: [], remove: [] },
        skillCollections: { add: [], remove: [] },
        prompt: "New prompt.",
      })
    );
    await waitFor(() => {
      expect(result.current.agents.isRefetchError).toBe(true);
      expect(result.current.open.fetchError).not.toBeNull();
    });
    const [saved] = result.current.agents.agents;
    expect(saved).toMatchObject({
      name: "Code Migrator",
      model: { id: "m2", name: "Granite" },
      prompt: "New prompt.",
    });
    expect(saved.readiness).toBeUndefined();
    // Its page edits from the same values.
    expect(result.current.open.agent).toEqual(saved);
  });

  it("shows a saved plan with what a plan read joins, and a new stage with its id", async () => {
    stubAgentic(server, {
      agents: [agent],
      models: [],
      plans: [plan],
      planRuns: [],
    });
    recordAgenticWrites(server, "plans", { update: defaultReply });
    const { result } = renderHook(() => ({
      agents: useFetchAgents(),
      plans: useFetchMigrationPlans({ withRunCounts: true }),
      update: useUpdateMigrationPlanMutation(ignore, ignore),
    }));
    await waitFor(() => {
      expect(result.current.agents.isSuccess).toBe(true);
      expect(result.current.plans.isSuccess).toBe(true);
    });
    const [before] = result.current.plans.migrationPlans;
    expect(before.migrationPaths).toHaveLength(1);

    stopListReads(server, "/hub/agentic/workflows", "failed");
    const stage = { instructions: "", requiresApproval: false };
    act(() =>
      result.current.update.mutate({
        id: "plan",
        name: "Java EE to Quarkus",
        description: "",
        stages: [
          { ...stage, id: "migrate", name: "Migrate", agent: { id: "a1" } },
          { ...stage, name: "Check", agent: { id: "a1" } },
        ],
      })
    );
    await waitFor(() => expect(result.current.plans.isRefetchError).toBe(true));
    const [saved] = result.current.plans.migrationPlans;
    expect(saved.stages.map(({ id, agent: { name } }) => [id, name])).toEqual([
      ["migrate", "Code Migrator"],
      ["check", "Code Migrator"],
    ]);
    expect(saved).toMatchObject({
      migrationPaths: before.migrationPaths,
      applicationImpact: before.applicationImpact,
      runCount: 0,
    });
  });

  it("shows the target profiles written to a plan, but not one whose write failed", async () => {
    stubAgentic(server, {
      agents: [agent],
      models: [],
      plans: [plan],
      planRuns: [],
    });
    recordAgenticWrites(server, "plans", {
      assign: ({ targetProfileId }) =>
        targetProfileId === 13 ? agenticError(403) : undefined,
      unassign: defaultReply,
    });
    const { result } = renderHook(() => ({
      plans: useFetchMigrationPlans(),
      write: useWriteTargetProfilePlansMutation(ignore),
    }));
    await waitFor(() => expect(result.current.plans.isSuccess).toBe(true));

    stopListReads(server, "/hub/agentic/workflows", "failed");
    const profile = (id: number) => ({
      archetype: { id: 1, name: "Java EE" },
      targetProfile: { id, name: `Profile ${id}` },
    });
    act(() =>
      result.current.write.mutate([
        { path: profile(11), planId: "plan", removes: true },
        { path: profile(12), planId: "plan" },
        { path: profile(13), planId: "plan" },
      ])
    );
    await waitFor(() => expect(result.current.plans.isRefetchError).toBe(true));
    expect(result.current.plans.migrationPlans[0].migrationPaths).toEqual([
      profile(12),
    ]);
  });

  it("shows a saved model with its provider, still the default, and to be verified only after a new model ID", async () => {
    stubAgentic(server, {
      models: [claude],
      providers: [anthropic],
    });
    recordAgenticWrites(server, "models", { update: defaultReply });
    const { result } = renderHook(() => ({
      models: useFetchModels(),
      update: useUpdateModelMutation(ignore, ignore),
    }));
    await waitFor(() =>
      expect(result.current.models.models[0]?.isOrganizationDefault).toBe(true)
    );

    stopListReads(server, "/hub/agentic/gateways", "failed");
    const request = {
      id: "m1",
      name: "Claude",
      description: "New description",
      provider: anthropic,
      model: "claude",
    };
    act(() => result.current.update.mutate(request));
    await waitFor(() =>
      expect(result.current.models.models[0].description).toBe(
        "New description"
      )
    );
    expect(result.current.models.models[0].verificationStatus).toBe("verified");

    act(() =>
      result.current.update.mutate({ ...request, model: "claude-next" })
    );
    await waitFor(() =>
      expect(result.current.models.models[0].model).toBe("claude-next")
    );
    expect(result.current.models.models).toEqual([
      expect.objectContaining({
        id: "m1",
        description: "New description",
        model: "claude-next",
        provider: { id: "p1", name: "Anthropic Production" },
        isOrganizationDefault: true,
        verificationStatus: "pending",
      }),
    ]);
  });

  it("no longer lists a deleted agent", async () => {
    stubAgentic(server, {
      agents: [agent, { ...agent, id: "a2", name: "Test Runner" }],
      models: [],
    });
    recordAgenticWrites(server, "agents", { delete: defaultReply });
    const { result } = renderHook(() => ({
      agents: useFetchAgents(),
      remove: useDeleteAgentMutation(ignore, ignore),
    }));
    await waitFor(() => expect(result.current.agents.agents).toHaveLength(2));

    stopListReads(server, "/hub/agentic/agents", "failed");
    act(() => result.current.remove.mutate("a1"));
    await waitFor(() =>
      expect(result.current.agents.isRefetchError).toBe(true)
    );
    expect(result.current.agents.agents.map(({ id }) => id)).toEqual(["a2"]);
  });
});

it("keeps the saved row when a read from before the save answers late", async () => {
  stubAgentic(server, { agents: [agent], models: [claude] });
  recordAgenticWrites(server, "agents", { update: defaultReply });
  // The agent's page: its list was read, and is not open.
  const queryClient = new QueryClient();
  const { result } = renderHook(() => useUpdateAgentMutation(ignore, ignore), {
    queryClient,
  });
  const key = agenticKeys.list("agents");
  queryClient.setQueryData(key, [agent]);
  let answer: (rows: Agent[]) => void = ignore;
  const late = queryClient
    .fetchQuery(key, () => new Promise<Agent[]>((done) => (answer = done)))
    .catch(ignore);
  act(() =>
    result.current.mutate({
      id: "a1",
      skills: { add: [], remove: [] },
      skillCollections: { add: [], remove: [] },
      prompt: "New prompt.",
    })
  );
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  await act(async () => {
    answer([agent]);
    await late;
  });
  expect(queryClient.getQueryData<Agent[]>(key)?.[0].prompt).toBe(
    "New prompt."
  );
});

// These writes change agents or collections from another page and do not
// return them, so their cached rows and details must be dropped.
describe("after a save that also changes other entities", () => {
  const collection = {
    id: "c1",
    name: "Java foundation",
    description: "",
    skills: [],
  };
  const skill = {
    id: "s1",
    name: "Java rules",
    sourceType: "inline",
  } as unknown as Skill;
  const other: Agent = { ...agent, id: "a2", name: "Test Runner" };

  const renderAgents = async () => {
    stubAgentic(server, {
      agents: [agent, other],
      models: [claude],
      skills: [skill],
      skillCollections: [collection],
    });
    const { result } = renderHook(() => ({
      agents: useFetchAgents(),
      open: useFetchAgentById("a1"),
      collections: useFetchSkillCollections(),
      setAgents: useUpdateSkillCollectionAgentsMutation(ignore, ignore),
      attach: useChangeSkillAttachmentsMutation(),
    }));
    await waitFor(() => {
      expect(result.current.agents.agents).toHaveLength(2);
      expect(result.current.open.agent).toBeDefined();
      expect(result.current.collections.skillCollections).toHaveLength(1);
    });
    return result;
  };

  it("forgets the agents a collection was given to", async () => {
    const result = await renderAgents();
    const writes: unknown[] = [];
    server.use(
      http.put("/hub/agentic/agents/a1", async ({ request }) => {
        writes.push(await request.json());
        server.use(
          ...["agents", "agents/:name"].map((path) =>
            http.get(
              `/hub/agentic/${path}`,
              () => new HttpResponse(null, { status: 403 })
            )
          )
        );
        return new HttpResponse(null, { status: 204 });
      })
    );
    act(() =>
      result.current.setAgents.mutate({
        collectionId: "c1",
        add: [{ id: "a1" }],
      })
    );
    await waitFor(() => {
      expect(result.current.agents.agents).toEqual([]);
      expect(result.current.agents.fetchError).not.toBeNull();
      expect(result.current.open.agent).toBeUndefined();
      expect(result.current.open.fetchError).not.toBeNull();
    });
    expect(writes).toHaveLength(1);
  });

  it("forgets the agents and the collections a skill was attached to", async () => {
    const result = await renderAgents();
    const written: string[] = [];
    server.use(
      ...["agents/a1", "skillcollections/c1"].map((path) =>
        http.put(`/hub/agentic/${path}`, () => {
          written.push(path);
          return new HttpResponse(null, { status: 204 });
        })
      )
    );
    stopListReads(server, "/hub/agentic/agents", "slow");
    stopListReads(server, "/hub/agentic/skillcollections", "slow");
    act(() =>
      result.current.attach.mutate({
        skillId: "s1",
        attach: [
          { type: "agent", id: "a1", name: "Code Migrator" },
          { type: "skillCollection", id: "c1", name: "Java foundation" },
        ],
      })
    );
    // Loading again: never the rows from before.
    await waitFor(() => {
      expect(result.current.agents.isLoading).toBe(true);
      expect(result.current.collections.isLoading).toBe(true);
    });
    expect(result.current.agents.agents).toEqual([]);
    expect(result.current.collections.skillCollections).toEqual([]);
    expect(written.sort()).toEqual(["agents/a1", "skillcollections/c1"]);
  });
});
