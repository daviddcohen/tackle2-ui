import { MigrationPlan, PlanRun } from "@app/agentic";
import {
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useFetchMigrationPlanById, useFetchMigrationPlans } from "./plans";

const plan: MigrationPlan = {
  id: "plan",
  name: "Plan",
  description: "",
  stages: [],
};

const run = (id: string): PlanRun => ({
  id,
  name: id,
  planId: "plan",
  planName: "Plan",
  applications: [{ id: 1, name: "Inventory" }],
  status: "Succeeded",
  targetBranch: "main",
  startedAt: "2026-11-02T09:00:00Z",
  stageRuns: [],
});

describe("useFetchMigrationPlanById", () => {
  it("counts the plan's runs from its runs", async () => {
    stubAgentic(server, { plans: [plan], planRuns: [run("1"), run("2")] });
    const { result } = renderHook(() => useFetchMigrationPlanById("plan"));
    await waitFor(() => expect(result.current.migrationPlan?.runCount).toBe(2));
  });

  it("shows the plan while its runs load, with no count yet", async () => {
    stubAgentic(server, { plans: [plan] });
    stubAgenticPending(server, "planRuns");
    const { result } = renderHook(() => useFetchMigrationPlanById("plan"));
    await waitFor(() =>
      expect(result.current.migrationPlan?.name).toBe("Plan")
    );
    expect(result.current.migrationPlan?.runCount).toBeUndefined();
  });

  it("reads no runs without a plan id", async () => {
    const reads: string[] = [];
    stubAgentic(server, {
      plans: [plan],
      planRuns: () => {
        reads.push("planRuns");
        return [run("1")];
      },
    });
    const { result } = renderHook(() => useFetchMigrationPlanById(undefined));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(result.current.migrationPlan).toBeUndefined();
    expect(reads).toEqual([]);
  });
});

describe("useFetchMigrationPlans", () => {
  it("reads the runs only when asked to count them", async () => {
    const reads: string[] = [];
    stubAgentic(server, {
      plans: [plan],
      planRuns: () => {
        reads.push("planRuns");
        return [run("1"), run("2")];
      },
    });
    const plain = renderHook(() => useFetchMigrationPlans());
    await waitFor(() => expect(plain.result.current.isSuccess).toBe(true));
    expect(plain.result.current.migrationPlans[0].runCount).toBeUndefined();
    expect(reads).toEqual([]);

    const counted = renderHook(() =>
      useFetchMigrationPlans({ withRunCounts: true })
    );
    await waitFor(() =>
      expect(counted.result.current.migrationPlans[0]?.runCount).toBe(2)
    );
    expect(reads).toEqual(["planRuns"]);
  });
});
