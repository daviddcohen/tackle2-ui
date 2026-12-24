import { QueryClient, QueryObserver } from "@tanstack/react-query";

import { resetSharedLists, sharedList } from "@app/api/rest/agentic/lists";

import { AgenticQueryGroup, agenticKeys, invalidateAgentic } from ".";

// Pages name and count each other's resources: a saved skill shows on the
// pages of agents and plans too.
it("a write marks every agentic list and detail stale, but not the models an endpoint lists", async () => {
  const groups: AgenticQueryGroup[] = [
    "skills",
    "skillCollections",
    "models",
    "providers",
    "agents",
    "agentTestRuns",
    "plans",
    "planSkills",
    "skillPlans",
    "planRuns",
    "applicationMigrations",
    "agentRunObservability",
  ];
  const keys = groups.flatMap((group) => [
    agenticKeys.list(group),
    agenticKeys.detail(group, "1"),
  ]);
  const client = new QueryClient();
  [...keys, agenticKeys.detail("availableModels", "1")].forEach((key) =>
    client.setQueryData(key, [])
  );
  await invalidateAgentic(client);
  const stale = client
    .getQueryCache()
    .findAll({ predicate: ({ state }) => state.isInvalidated });
  expect(stale.map(({ queryKey }) => queryKey)).toEqual(keys);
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
    const refetched = invalidateAgentic(client);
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
