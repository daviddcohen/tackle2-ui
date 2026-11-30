import { PlanRun, StageAgentRun, StageRun } from "@app/agentic";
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

const mockGrantedScopes = { all: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.all,
}));

// The live session, as the stage page's hook sees it.
const mockSession = {
  pending: undefined as { id: string; title?: string } | undefined,
  problem: undefined as "lost" | "denying" | undefined,
  /** Whether `approve` finds the request (it sends the answer). */
  isSent: true,
  approve: jest.fn(),
  reconnect: jest.fn(),
  calls: [] as { name?: string; enabled: boolean }[],
  onClosedElsewhere: undefined as
    | ((closure: "answered" | "denied") => void)
    | undefined,
  onApproved: undefined as
    | ((outcome: "ran" | "failed" | "unconfirmed") => void)
    | undefined,
};
jest.mock("@app/queries/agentic", () => ({
  ...jest.requireActual("@app/queries/agentic"),
  useAcpSession: (
    name: string | undefined,
    options: {
      enabled: boolean;
      onClosedElsewhere: (closure: "answered" | "denied") => void;
      onApproved: (outcome: "ran" | "failed" | "unconfirmed") => void;
    }
  ) => {
    mockSession.calls.push({ name, enabled: options.enabled });
    mockSession.onClosedElsewhere = options.onClosedElsewhere;
    mockSession.onApproved = options.onApproved;
    return {
      pending: options.enabled ? mockSession.pending : undefined,
      approve: (id: string) => {
        mockSession.approve(id);
        return mockSession.isSent;
      },
      problem: options.enabled ? mockSession.problem : undefined,
      isReconnecting: false,
      reconnect: mockSession.reconnect,
    };
  },
}));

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
  mockGrantedScopes.all = true;
  mockSession.pending = undefined;
  mockSession.problem = undefined;
  mockSession.isSent = true;
  mockSession.calls = [];
});

// A stage in approve mode while its agent runs, on a real Hub.
const runningStage: StageRun = {
  ...stageRun,
  status: "Running",
};
const agentRun: StageAgentRun = {
  name: "run-2-stage-4",
  runId: "2",
  stageId: "4",
  phase: "Running",
  acpReady: true,
  containers: ["agent"],
};
const live = { stageRun: runningStage, agentRun };
const lastCall = () => mockSession.calls[mockSession.calls.length - 1];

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

  it("attaches to no live session while durable approvals are served", () => {
    renderHook(() => useApproveStage("2", live), {
      notifications: createMockNotifications(),
    });
    expect(lastCall()).toEqual({ name: "run-2-stage-4", enabled: false });
  });

  describe("live approvals", () => {
    beforeEach(() => withCapabilities({ stageApproval: false }));

    it("attaches to the shown agent run while it runs and listens", () => {
      renderHook(() => useApproveStage("2", live), {
        notifications: createMockNotifications(),
      });
      expect(lastCall()).toEqual({ name: "run-2-stage-4", enabled: true });
    });

    it.each<[string, Parameters<typeof useApproveStage>[1], boolean?]>([
      [
        "a stage that does not require approval",
        { stageRun: { ...runningStage, requiresApproval: false }, agentRun },
      ],
      [
        "an agent run that does not listen yet",
        { stageRun: runningStage, agentRun: { ...agentRun, acpReady: false } },
      ],
      [
        "an agent run that ended",
        {
          stageRun: runningStage,
          agentRun: { ...agentRun, phase: "Succeeded" },
        },
      ],
      ["no agent run", { stageRun: runningStage }],
      ["a user without the live session scope", live, false],
    ])("does not attach for %s", (_, liveArgs, granted = true) => {
      mockGrantedScopes.all = granted;
      renderHook(() => useApproveStage("2", liveArgs), {
        notifications: createMockNotifications(),
      });
      expect(lastCall().enabled).toBe(false);
    });

    it("offers no approval without a pending request", () => {
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications: createMockNotifications(),
      });
      expect(result.current.approve).toBeUndefined();
      expect(result.current.permissionRequest).toBeUndefined();
    });

    it("approves the pending request in the session, not the stage", async () => {
      mockSession.pending = { id: "kperm-1", title: "shell · mvn verify" };
      const writes = recordAgenticWrites(server, "planRuns", {});
      const notifications = createMockNotifications();
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications,
      });
      expect(result.current.permissionRequest).toEqual(mockSession.pending);

      await act(() => result.current.approve?.(runningStage, "kperm-1"));

      expect(mockSession.approve).toHaveBeenCalledWith("kperm-1");
      expect(writes.approve ?? []).toEqual([]);
      // Approved only once the agent says the action runs.
      expect(notifications.pushNotification).not.toHaveBeenCalled();
      act(() => mockSession.onApproved?.("ran"));
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Request approved",
        variant: "success",
      });
    });

    it("says what the agent did with an approval it did not confirm", () => {
      const notifications = createMockNotifications();
      renderHook(() => useApproveStage("2", live), { notifications });

      act(() => mockSession.onApproved?.("unconfirmed"));
      act(() => mockSession.onApproved?.("failed"));

      expect(notifications.pushNotification.mock.calls).toEqual([
        [
          {
            title: "Approval sent",
            message:
              "The agent has not reported the action yet. Its transcript shows what it does next.",
            variant: "info",
          },
        ],
        [
          {
            title: "Action did not run",
            message:
              "The agent reports that the action did not run. The request may have closed before the approval reached it.",
            variant: "warning",
          },
        ],
      ]);
    });

    it("approves the request its confirm was opened for, not a newer one", async () => {
      mockSession.pending = { id: "kperm-2", title: "shell · rm -rf" };
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications: createMockNotifications(),
      });

      await act(() => result.current.approve?.(runningStage, "kperm-1"));

      expect(mockSession.approve.mock.calls).toEqual([["kperm-1"]]);
    });

    it("approves nothing without the request its confirm was opened for", async () => {
      mockSession.pending = { id: "kperm-1" };
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications: createMockNotifications(),
      });

      await act(() => result.current.approve?.(runningStage));

      expect(mockSession.approve).not.toHaveBeenCalled();
    });

    it("says nothing was sent for a request that closed first", async () => {
      // The confirm's request closed while another one is now pending.
      mockSession.pending = { id: "kperm-2" };
      mockSession.isSent = false;
      const notifications = createMockNotifications();
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications,
      });

      await act(() => result.current.approve?.(runningStage, "kperm-1"));

      expect(mockSession.approve.mock.calls).toEqual([["kperm-1"]]);

      expect(notifications.pushNotification.mock.calls).toEqual([
        [
          {
            title: "Request already closed",
            message: "Nothing was sent.",
            variant: "warning",
          },
        ],
      ]);
    });

    it("says when a request closed without this page's answer", () => {
      const notifications = createMockNotifications();
      renderHook(() => useApproveStage("2", live), { notifications });

      act(() => mockSession.onClosedElsewhere?.("answered"));
      act(() => mockSession.onClosedElsewhere?.("denied"));

      // A run that ended closes a request the same way as a timeout.
      expect(notifications.pushNotification.mock.calls).toEqual([
        [
          {
            title: "Request answered",
            message: "Someone answered it in another session.",
            variant: "info",
          },
        ],
        [
          {
            title: "Request denied",
            message: "The request closed without an answer.",
            variant: "warning",
          },
        ],
      ]);
    });

    it("gives the page the session's problem, with Reconnect, while no request shows", () => {
      mockSession.problem = "lost";
      const { result, rerender } = renderHook(
        () => useApproveStage("2", live),
        { notifications: createMockNotifications() }
      );
      expect(result.current.liveSession).toEqual({
        problem: "lost",
        isReconnecting: false,
        onReconnect: mockSession.reconnect,
      });

      mockSession.pending = { id: "kperm-1" };
      rerender();
      expect(result.current.liveSession).toBeUndefined();
    });
  });
});
