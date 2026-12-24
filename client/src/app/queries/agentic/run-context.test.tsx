import { PlanRun } from "@app/agentic";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useFetchPlanRuns } from "./plan-runs";

const runOf = (name: string, application: PlanRun["application"]): PlanRun => ({
  name,
  plan: { id: "plan", name: "Plan" },
  application,
  status: "Succeeded",
  targetBranch: "main",
  createdAt: "2026-11-02T08:59:00Z",
  stageRuns: [],
});

const inventoryRun = runOf("plan-x7k2p", { id: 1, name: "Inventory" });
const billingRun = runOf("plan-b4m9q", { id: 2, name: "Billing" });

describe("the names shown on a run", () => {
  it("shows the name of an application added since the last read", async () => {
    stubAgentic(server, { planRuns: [inventoryRun] });
    const { result } = renderHook(() => useFetchPlanRuns());
    const applicationNames = () =>
      result.current.planRuns.map(({ application }) => application?.name);
    await waitFor(() => expect(applicationNames()).toEqual(["Inventory"]));

    stubAgentic(server, { planRuns: [inventoryRun, billingRun] });
    await act(() => result.current.refetch());
    await waitFor(() =>
      expect(applicationNames()).toEqual(["Inventory", "Billing"])
    );
  });
});
