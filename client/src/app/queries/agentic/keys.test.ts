import { QueryClient } from "@tanstack/react-query";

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
});
