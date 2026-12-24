import { PlanRun } from "@app/agentic";
import { agenticError, stubAgentic } from "@app/test-config/agentic-stubs";
import { renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useFetchPlanRun } from "./plan-runs";

const RUN = "plan-x7k2p";

const failedRun: PlanRun = {
  name: RUN,
  plan: { id: "plan", name: "Plan" },
  application: { id: 1, name: "Inventory" },
  status: "Failed",
  targetBranch: "main",
  createdAt: "2026-11-02T08:59:00Z",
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
    },
  ],
};

describe("useFetchPlanRun", () => {
  it("shows the plan run when its agent runs cannot be read", async () => {
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    stubAgentic(server, {
      planRuns: [failedRun],
      stageAgentRuns: agenticError(403),
    });
    const { result } = renderHook(() => useFetchPlanRun(RUN));
    await waitFor(() => expect(result.current.planRun?.status).toBe("Failed"));
    await waitFor(() =>
      expect(result.current.agentRunsFetchError).not.toBeNull()
    );
    expect(result.current.fetchError).toBeNull();
    consoleError.mockRestore();
  });
});
