import { PlanRun } from "@app/agentic";
import {
  agenticError,
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { renderHook, waitFor } from "@app/test-config/test-utils";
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
