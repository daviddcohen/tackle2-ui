import { PlanRun, StageRun } from "@app/agentic";
import {
  agenticError,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  act,
  createMockNotifications,
  renderHook,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useApproveStage } from "./use-approve-stage";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const stageRun: StageRun = {
  stageId: "4",
  name: "Analyze",
  agent: { id: "1", name: "Migration Proposal Agent" },
  instructions: "",
  requiresApproval: true,
  order: 1,
  status: "AwaitingApproval",
};

// The run whose stage waits: approving reads it to find what waits.
const planRun: PlanRun = {
  id: "2",
  name: "Run #2",
  planId: "1",
  planName: "Plan",
  applications: [{ id: 1, name: "Customer Management" }],
  status: "AwaitingApproval",
  targetBranch: "main",
  startedAt: "2026-11-10T10:00:00Z",
  stageRuns: [{ ...stageRun, startedAt: "2026-11-10T10:00:00Z" }],
};

beforeEach(() => {
  stubAgentic(server, { planRuns: [planRun] });
});

describe("useApproveStage", () => {
  it("approves the stage and says so by its name", async () => {
    const writes = recordAgenticWrites(server, "planRuns", {
      approve: ({ runId }) => ({ id: runId, stageRuns: [] }) as never,
    });
    const notifications = createMockNotifications();
    const { result } = renderHook(() => useApproveStage("2"), {
      notifications,
    });

    await act(() => result.current.approve?.(stageRun));

    expect(writes.approve).toEqual([{ runId: "2", stageId: "4" }]);
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Analyze approved",
      variant: "success",
    });
  });

  it("reports the server's message and rejects when approval fails", async () => {
    recordAgenticWrites(server, "planRuns", {
      approve: agenticError(409, "Stage is not waiting"),
    });
    const notifications = createMockNotifications();
    const { result } = renderHook(() => useApproveStage("2"), {
      notifications,
    });

    await act(() =>
      expect(result.current.approve?.(stageRun)).rejects.toBeTruthy()
    );

    expect(notifications.pushNotification).toHaveBeenCalledTimes(1);
    expect(notifications.pushNotification).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "danger" })
    );
  });

  it("offers no approval on a server without durable stage approvals", () => {
    withCapabilities({ stageApproval: false });
    const { result } = renderHook(() => useApproveStage("2"), {
      notifications: createMockNotifications(),
    });
    expect(result.current.approve).toBeUndefined();
  });
});
