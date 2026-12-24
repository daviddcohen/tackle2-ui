import type {
  ApplicationMigrationView,
  PlanRun,
  RunStatus,
} from "@app/agentic";

import {
  POLL_AWAITING_DECISION_MS,
  POLL_RUN_MS,
  isUsableId,
  migrationsPollInterval,
  planRunsPollInterval,
} from ".";

const run = (status: RunStatus): PlanRun => ({
  name: `plan-${status}`,
  plan: { id: "1", name: "Plan" },
  status,
  targetBranch: "main",
  createdAt: "2026-10-01T09:00:00Z",
  stageRuns: [],
});

const migration = (runPhase: RunStatus): ApplicationMigrationView => ({
  configured: true,
  intervention: runPhase === "AwaitingApproval" ? "actionRequired" : "none",
  stages: [],
  runPhase,
});

describe("how often runs are read again", () => {
  it.each<[string, RunStatus[], number | false]>([
    ["not once all ended", ["Succeeded", "Failed"], false],
    [
      "often while one progresses",
      ["AwaitingApproval", "Running"],
      POLL_RUN_MS,
    ],
    [
      "slowly while they only wait for a decision",
      ["AwaitingApproval", "Failed"],
      POLL_AWAITING_DECISION_MS,
    ],
  ])("%s", (_case, statuses, expected) => {
    expect(planRunsPollInterval(statuses.map(run))).toBe(expected);
    // The same for the migration state of the applications.
    expect(
      migrationsPollInterval(
        Object.fromEntries(statuses.map(migration).entries())
      )
    ).toBe(expected);
  });
});

it("finds only a real id usable", () => {
  const ids = ["2", "java", undefined, null, "", " ", "NaN", "undefined"];
  expect(ids.filter((id) => isUsableId(id))).toEqual(["2", "java"]);
});
