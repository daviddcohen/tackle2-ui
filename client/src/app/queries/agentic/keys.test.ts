import { QueryClient, QueryObserver } from "@tanstack/react-query";

import { resetSharedLists, sharedList } from "@app/api/rest/agentic/lists";

import {
  AgenticQueryGroup,
  MUTATION_EFFECTS,
  agenticKeys,
  invalidateAgentic,
} from ".";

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

  it("refreshes the reads that join a renamed skill or a changed model", () => {
    // Test runs name their added skills; agent runs show the Model's name
    // and context window.
    expect(MUTATION_EFFECTS.skill).toContain("agentTestRuns");
    expect(MUTATION_EFFECTS.model).toContain("agentRunObservability");
  });

  it("refreshes every read that joins an application's name", () => {
    expect(MUTATION_EFFECTS.application).toEqual(
      expect.arrayContaining([
        "planRuns",
        "agentRunObservability",
        "agentTestRuns",
      ])
    );
  });
});

describe("the refetch after a write", () => {
  afterEach(resetSharedLists);

  it("asks the Hub again instead of joining a read that began before the write settled", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const reads: ((value: string[]) => void)[] = [];
    const load = jest.fn(
      () => new Promise<string[]>((resolve) => reads.push(resolve))
    );
    // A list on screen, being refetched (TanStack restarts only a fetch that
    // already has data).
    client.setQueryData(agenticKeys.list("skills"), ["on screen"]);
    const observer = new QueryObserver(client, {
      queryKey: agenticKeys.list("skills"),
      queryFn: () => sharedList("/skills", load),
    });
    const unsubscribe = observer.subscribe(() => {});
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);

    // The read in flight is answered with what the write replaced.
    const refetched = invalidateAgentic(client, "skill");
    reads[0](["before the write"]);
    await Promise.resolve();
    reads[1]?.(["after the write"]);
    await refetched;

    expect(load).toHaveBeenCalledTimes(2);
    expect(client.getQueryData(agenticKeys.list("skills"))).toEqual([
      "after the write",
    ]);
    unsubscribe();
    client.clear();
  });
});
