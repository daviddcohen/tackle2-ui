import { ApplicationMigrationPath } from "@app/agentic";

import { targetProfileCandidates } from "./run-target-profile";

const path = (id: number, planId?: string): ApplicationMigrationPath => ({
  archetype: { id: 1, name: "Java EE" },
  targetProfile: { id, name: `Profile ${id}` },
  ...(planId != null ? { plan: { id: planId, name: planId } } : {}),
});
const openJdk = path(12, "lift");
const java8 = path(32, "lift");

describe("a run's target profile", () => {
  it("is one of those that use the plan, each once", () => {
    expect(
      targetProfileCandidates(
        [java8, path(11, "quarkus"), openJdk, path(13), openJdk],
        "lift"
      )
    ).toEqual([openJdk, java8]);
  });
});
