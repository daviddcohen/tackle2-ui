import { PlanRun } from "@app/agentic";
import {
  agenticError,
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useFetchPlanRun } from "./plan-runs";

const failedRun: PlanRun = {
  id: "1",
  name: "Run #1",
  planId: "plan",
  planName: "Plan",
  applications: [{ id: 1, name: "Inventory" }],
  status: "Failed",
  targetBranch: "main",
  startedAt: "2026-11-02T09:00:00Z",
  completedAt: "2026-11-02T09:30:00Z",
  stageRuns: [
    {
      stageId: "migrate",
      name: "Migrate",
      agent: { id: "agent", name: "Agent" },
      instructions: "",
      requiresApproval: false,
      order: 1,
      status: "Failed",
      startedAt: "2026-11-02T09:00:05Z",
      completedAt: "2026-11-02T09:29:00Z",
      // On the Hub: the stop reason of the stage's AgentRun.
      output: "gateway refused the request",
    },
  ],
};

describe("useFetchPlanRun", () => {
  it("adds a failed stage's reason once its agent runs are read", async () => {
    stubAgentic(server, { planRuns: [failedRun] });
    const { result } = renderHook(() => useFetchPlanRun("1"));
    await waitFor(() =>
      expect(result.current.planRun?.stageRuns[0].output).toBe(
        "gateway refused the request"
      )
    );
  });

  it("shows the run when its agent runs cannot be read", async () => {
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    stubAgentic(server, {
      planRuns: [failedRun],
      stageAgentRuns: agenticError(403),
    });
    const { result } = renderHook(() => useFetchPlanRun("1"));
    await waitFor(() => expect(result.current.planRun?.status).toBe("Failed"));
    expect(result.current.fetchError).toBeNull();
    expect(result.current.planRun?.stageRuns[0]).not.toHaveProperty("output");
    consoleError.mockRestore();
  });

  it("shows the run while its agent runs are read", async () => {
    stubAgentic(server, { planRuns: [failedRun] });
    stubAgenticPending(server, "stageAgentRuns");
    const { result } = renderHook(() => useFetchPlanRun("1"));
    await waitFor(() => expect(result.current.planRun?.status).toBe("Failed"));
    expect(result.current.isLoading).toBe(false);
  });
});

describe("useFetchPlanRun polling", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const advance = async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
    }
  };

  const runningRun: PlanRun = {
    ...failedRun,
    status: "Running",
    completedAt: undefined,
    stageRuns: failedRun.stageRuns.map((stageRun) => ({
      ...stageRun,
      status: "Running",
      completedAt: undefined,
      output: undefined,
    })),
  };

  it("keeps polling a live run through a Hub outage and catches up once the Hub answers", async () => {
    // The query logs its failures.
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    let hub: "running" | "down" | "finished" = "running";
    stubAgentic(server, {
      planRuns: () =>
        hub === "down"
          ? agenticError(503, "the Hub is restarting")
          : [hub === "running" ? runningRun : failedRun],
    });
    const { result } = renderHook(() => useFetchPlanRun("1"));
    await waitFor(() => expect(result.current.planRun?.status).toBe("Running"));

    hub = "down";
    // The next poll and its one retry fail: the run read before stays.
    await advance(7000);
    await waitFor(() => expect(result.current.fetchError).not.toBeNull());
    expect(result.current.planRun?.status).toBe("Running");

    // Back: the next poll reads the run again, without a focus or a reload.
    hub = "finished";
    await advance(6000);
    await waitFor(() => expect(result.current.fetchError).toBeNull());
    expect(result.current.planRun?.status).toBe("Failed");
    consoleError.mockRestore();
  });

  it("stops polling a run the Hub refuses (4xx) until it is asked again", async () => {
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    let requests = 0;
    let refused = false;
    stubAgentic(server, {
      planRuns: () => {
        requests += 1;
        return refused ? agenticError(403, "Forbidden") : [runningRun];
      },
    });
    const { result } = renderHook(() => useFetchPlanRun("1"));
    await waitFor(() => expect(result.current.planRun?.status).toBe("Running"));

    refused = true;
    await advance(6000);
    await waitFor(() => expect(result.current.fetchError).not.toBeNull());
    const afterRefusal = requests;
    await advance(20000);
    expect(requests).toBe(afterRefusal);
    consoleError.mockRestore();
  });
});
