import { useQuery } from "@tanstack/react-query";

import { PlanRun, StageAgentRun, StageRun } from "@app/agentic";
import { liveRequestKey } from "@app/queries/agentic";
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

// The live sessions, as the stage page's hook sees them.
type MockRequest = {
  agentRun: string;
  key: string;
  id: string;
  title?: string;
};
const mockSession = {
  /** The oldest request, when `requests` is not given. */
  pending: undefined as MockRequest | undefined,
  /** Every request, oldest first. */
  requests: undefined as MockRequest[] | undefined,
  states: [] as {
    agentRun: string;
    problem?: "lost" | "denying" | "refused";
    isReconnecting: boolean;
    hasRequest: boolean;
    hasQuestion: boolean;
  }[],
  /** Whether `approve` finds the request (it sends the answer). */
  isSent: true,
  approve: jest.fn(),
  reconnect: jest.fn(),
  /** The agent runs each render attached to. */
  calls: [] as string[][],
  onClosedElsewhere: undefined as
    | ((closure: "answered" | "denied") => void)
    | undefined,
  onApproved: undefined as
    | ((outcome: "ran" | "failed" | "unconfirmed") => void)
    | undefined,
};
jest.mock("@app/queries/agentic", () => ({
  ...jest.requireActual("@app/queries/agentic"),
  useAcpSessions: (
    names: string[],
    options: {
      onClosedElsewhere: (closure: "answered" | "denied") => void;
      onApproved: (outcome: "ran" | "failed" | "unconfirmed") => void;
    }
  ) => {
    mockSession.calls.push(names);
    mockSession.onClosedElsewhere = options.onClosedElsewhere;
    mockSession.onApproved = options.onApproved;
    const requests =
      names.length === 0
        ? []
        : (mockSession.requests ??
          (mockSession.pending != null ? [mockSession.pending] : []));
    return {
      pending: requests[0],
      requests,
      approve: (key: string) => {
        mockSession.approve(key);
        return mockSession.isSent;
      },
      states: mockSession.states.filter(({ agentRun }) =>
        names.includes(agentRun)
      ),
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
  mockSession.requests = undefined;
  mockSession.states = [];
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
const live = { stageRun: runningStage, agentRuns: [agentRun] };
const lastCall = () => mockSession.calls[mockSession.calls.length - 1];
/** A request of `agentRun`, as the sessions report it. */
const pendingOf = (id: string, title?: string, run = agentRun.name) => ({
  agentRun: run,
  key: liveRequestKey(run, id),
  id,
  title,
});
/** A session's state, as the sessions report it. */
const stateOf = (
  run: string,
  state: Partial<(typeof mockSession.states)[number]>
) => ({
  agentRun: run,
  isReconnecting: false,
  hasRequest: false,
  hasQuestion: false,
  ...state,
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

  it("attaches to no live session while durable approvals are served", () => {
    renderHook(() => useApproveStage("2", live), {
      notifications: createMockNotifications(),
    });
    expect(lastCall()).toEqual([]);
  });

  describe("live approvals", () => {
    beforeEach(() => withCapabilities({ stageApproval: false }));

    const customer = { id: 1, name: "Customer Management" };
    const inventory = { id: 2, name: "Inventory Service" };
    const billing = { id: 3, name: "Billing" };
    const customerRun = { ...agentRun, application: customer };
    const inventoryRun: StageAgentRun = {
      ...agentRun,
      name: "run-2-stage-4-app-2",
      application: inventory,
    };
    /** The stage on several applications, each agent run as given. */
    const several = (...agentRuns: StageAgentRun[]) => ({
      stageRun: runningStage,
      agentRuns,
      isSeveral: true,
    });

    it("attaches to the agent run while it runs and listens", () => {
      renderHook(() => useApproveStage("2", live), {
        notifications: createMockNotifications(),
      });
      expect(lastCall()).toEqual(["run-2-stage-4"]);
    });

    it("attaches to every application's agent run that runs and listens", () => {
      renderHook(
        () =>
          useApproveStage(
            "2",
            several(customerRun, inventoryRun, {
              ...agentRun,
              name: "run-2-stage-4-app-3",
              application: billing,
              acpReady: false,
            })
          ),
        { notifications: createMockNotifications() }
      );
      expect(lastCall()).toEqual(["run-2-stage-4", "run-2-stage-4-app-2"]);
    });

    it.each<[string, Parameters<typeof useApproveStage>[1], boolean?]>([
      [
        "a stage that does not require approval",
        {
          stageRun: { ...runningStage, requiresApproval: false },
          agentRuns: [agentRun],
        },
      ],
      [
        "an agent run that does not listen yet",
        {
          stageRun: runningStage,
          agentRuns: [{ ...agentRun, acpReady: false }],
        },
      ],
      [
        "an agent run that ended",
        {
          stageRun: runningStage,
          agentRuns: [{ ...agentRun, phase: "Succeeded" }],
        },
      ],
      ["no agent run", { stageRun: runningStage }],
      ["a user without the live session scope", live, false],
    ])("does not attach for %s", (_, liveArgs, granted = true) => {
      mockGrantedScopes.all = granted;
      renderHook(() => useApproveStage("2", liveArgs), {
        notifications: createMockNotifications(),
      });
      expect(lastCall()).toEqual([]);
    });

    it("offers no approval without a pending request", () => {
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications: createMockNotifications(),
      });
      expect(result.current.approve).toBeUndefined();
      expect(result.current.permissionRequest).toBeUndefined();
    });

    it("approves the pending request in the session, not the stage", async () => {
      mockSession.pending = pendingOf("kperm-1", "shell · mvn verify");
      const writes = recordAgenticWrites(server, "planRuns", {});
      const notifications = createMockNotifications();
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications,
      });
      expect(result.current.permissionRequest).toEqual({
        id: liveRequestKey("run-2-stage-4", "kperm-1"),
        title: "shell · mvn verify",
        applicationName: undefined,
      });

      await act(() =>
        result.current.approve?.(
          runningStage,
          liveRequestKey("run-2-stage-4", "kperm-1")
        )
      );

      expect(mockSession.approve).toHaveBeenCalledWith(
        liveRequestKey("run-2-stage-4", "kperm-1")
      );
      expect(writes.approve ?? []).toEqual([]);
      // Approved only once the agent says the action runs.
      expect(notifications.pushNotification).not.toHaveBeenCalled();
      act(() => mockSession.onApproved?.("ran"));
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Request approved",
        variant: "success",
      });
    });

    it("names the application whose agent asks in a run on several", () => {
      mockSession.pending = pendingOf(
        "kperm-1",
        "shell · mvn verify",
        inventoryRun.name
      );
      const { result } = renderHook(
        () => useApproveStage("2", several(customerRun, inventoryRun)),
        { notifications: createMockNotifications() }
      );
      expect(result.current.permissionRequest).toEqual({
        id: liveRequestKey("run-2-stage-4-app-2", "kperm-1"),
        title: "shell · mvn verify",
        applicationName: "Inventory Service",
        applicationId: 2,
      });
    });

    it("counts the requests that wait while one shows, and moves to the next", () => {
      mockSession.requests = [
        pendingOf("kperm-1", "shell · mvn verify"),
        pendingOf("kperm-2", "shell · git push"),
        pendingOf("kperm-3", "shell · rm -rf target"),
      ];
      const { result, rerender } = renderHook(
        () => useApproveStage("2", live),
        { notifications: createMockNotifications() }
      );
      expect(result.current.permissionRequest).toMatchObject({
        id: liveRequestKey("run-2-stage-4", "kperm-1"),
        waiting: { count: 2 },
      });
      expect(
        result.current.permissionRequest?.waiting?.applicationNames
      ).toBeUndefined();

      act(() => result.current.permissionRequest?.waiting?.onShowNext());
      expect(result.current.permissionRequest).toMatchObject({
        id: liveRequestKey("run-2-stage-4", "kperm-2"),
        title: "shell · git push",
        waiting: { count: 2 },
      });
      act(() => result.current.permissionRequest?.waiting?.onShowNext());
      act(() => result.current.permissionRequest?.waiting?.onShowNext());
      // After the last, the oldest again.
      expect(result.current.permissionRequest?.id).toBe(
        liveRequestKey("run-2-stage-4", "kperm-1")
      );

      // Once the shown request closes, the oldest shows; the last one left
      // has nothing to wait behind it.
      act(() => result.current.permissionRequest?.waiting?.onShowNext());
      mockSession.requests = [
        pendingOf("kperm-1", "shell · mvn verify"),
        pendingOf("kperm-3", "shell · rm -rf target"),
      ];
      rerender();
      expect(result.current.permissionRequest).toMatchObject({
        id: liveRequestKey("run-2-stage-4", "kperm-1"),
        waiting: { count: 1 },
      });
      mockSession.requests = [pendingOf("kperm-3", "shell · rm -rf target")];
      rerender();
      expect(result.current.permissionRequest?.id).toBe(
        liveRequestKey("run-2-stage-4", "kperm-3")
      );
      expect(result.current.permissionRequest?.waiting).toBeUndefined();
    });

    it("names the applications whose requests wait in a run on several", () => {
      const billingRun: StageAgentRun = {
        ...agentRun,
        name: "run-2-stage-4-app-3",
        application: billing,
      };
      mockSession.requests = [
        pendingOf("kperm-1", "shell · mvn verify", inventoryRun.name),
        pendingOf("kperm-1", "shell · git push", billingRun.name),
        pendingOf("kperm-2", "shell · mvn test", inventoryRun.name),
        pendingOf("kperm-1", "shell · ls", customerRun.name),
      ];
      const { result } = renderHook(
        () =>
          useApproveStage("2", several(customerRun, inventoryRun, billingRun)),
        { notifications: createMockNotifications() }
      );
      expect(result.current.permissionRequest).toMatchObject({
        applicationName: "Inventory Service",
        waiting: {
          count: 3,
          applicationNames: [
            "Billing",
            "Inventory Service",
            "Customer Management",
          ],
        },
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

    it("points to no transcript where the server keeps none", () => {
      withCapabilities({ stageApproval: false, agentRunTranscript: false });
      const notifications = createMockNotifications();
      renderHook(() => useApproveStage("2", live), { notifications });

      act(() => mockSession.onApproved?.("unconfirmed"));

      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Approval sent",
        message: "The agent has not reported the action yet.",
        variant: "info",
      });
    });

    it("approves the request its confirm was opened for, not a newer one", async () => {
      mockSession.pending = pendingOf("kperm-2", "shell · rm -rf");
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications: createMockNotifications(),
      });

      await act(() =>
        result.current.approve?.(
          runningStage,
          liveRequestKey("run-2-stage-4", "kperm-1")
        )
      );

      expect(mockSession.approve.mock.calls).toEqual([
        [liveRequestKey("run-2-stage-4", "kperm-1")],
      ]);
    });

    it("approves nothing without the request its confirm was opened for", async () => {
      mockSession.pending = pendingOf("kperm-1");
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications: createMockNotifications(),
      });

      await act(() => result.current.approve?.(runningStage));

      expect(mockSession.approve).not.toHaveBeenCalled();
    });

    it("says nothing was sent for a request that closed first", async () => {
      // The confirm's request closed while another one is now pending.
      mockSession.pending = pendingOf("kperm-2");
      mockSession.isSent = false;
      const notifications = createMockNotifications();
      const { result } = renderHook(() => useApproveStage("2", live), {
        notifications,
      });

      await act(() =>
        result.current.approve?.(
          runningStage,
          liveRequestKey("run-2-stage-4", "kperm-1")
        )
      );

      expect(mockSession.approve.mock.calls).toEqual([
        [liveRequestKey("run-2-stage-4", "kperm-1")],
      ]);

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
      mockSession.states = [stateOf(agentRun.name, { problem: "lost" })];
      const { result, rerender } = renderHook(
        () => useApproveStage("2", live),
        { notifications: createMockNotifications() }
      );
      expect(result.current.liveSessions).toEqual([
        {
          problem: "lost",
          applicationName: undefined,
          isReconnecting: false,
          onReconnect: expect.any(Function),
        },
      ]);
      act(() => result.current.liveSessions[0].onReconnect());
      expect(mockSession.reconnect.mock.calls).toEqual([[agentRun.name]]);

      mockSession.states = [
        stateOf(agentRun.name, { problem: "denying", hasRequest: true }),
      ];
      rerender();
      expect(result.current.liveSessions).toEqual([]);
    });

    it("gives one notice per problem, naming the one application that has it", () => {
      const billingRun: StageAgentRun = {
        ...agentRun,
        name: "run-2-stage-4-app-3",
        application: billing,
      };
      mockSession.states = [
        stateOf(customerRun.name, { problem: "denying" }),
        stateOf(inventoryRun.name, { problem: "lost" }),
        stateOf(billingRun.name, { problem: "lost", isReconnecting: true }),
      ];
      const { result } = renderHook(
        () =>
          useApproveStage("2", several(customerRun, inventoryRun, billingRun)),
        { notifications: createMockNotifications() }
      );
      expect(
        result.current.liveSessions.map(
          ({ problem, applicationName, applicationCount, isReconnecting }) => ({
            problem,
            applicationName,
            applicationCount,
            isReconnecting,
          })
        )
      ).toEqual([
        {
          problem: "lost",
          applicationName: undefined,
          applicationCount: 2,
          isReconnecting: false,
        },
        {
          problem: "denying",
          applicationName: "Customer Management",
          applicationCount: 1,
          isReconnecting: false,
        },
      ]);

      // Reconnect dials again the sessions of its notice not already doing so.
      act(() => result.current.liveSessions[0].onReconnect());
      expect(mockSession.reconnect.mock.calls).toEqual([[inventoryRun.name]]);
    });

    it("says when an agent asked a question, naming its application", () => {
      mockSession.states = [
        stateOf(customerRun.name, {}),
        stateOf(inventoryRun.name, { hasQuestion: true }),
      ];
      const { result } = renderHook(
        () => useApproveStage("2", several(customerRun, inventoryRun)),
        { notifications: createMockNotifications() }
      );
      expect(result.current.liveQuestion).toEqual({
        applicationName: "Inventory Service",
      });
    });

    it("reads the agent runs every second while one starts, then at the usual pace", () => {
      jest.useFakeTimers();
      try {
        const refetchAgentRuns = jest.fn();
        const { rerender } = renderHook(
          ({ agentRuns }: { agentRuns: StageAgentRun[] }) =>
            useApproveStage("2", {
              stageRun: runningStage,
              agentRuns,
              refetchAgentRuns,
            }),
          {
            notifications: createMockNotifications(),
            initialProps: {
              agentRuns: [{ ...agentRun, phase: "Pending", acpReady: false }],
            },
          }
        );
        act(() => jest.advanceTimersByTime(2_000));
        expect(refetchAgentRuns).toHaveBeenCalledTimes(2);
        // A read still under way is kept, not replaced by the next one.
        expect(refetchAgentRuns).toHaveBeenLastCalledWith({
          cancelRefetch: false,
        });

        rerender({ agentRuns: [{ ...agentRun, acpReady: false }] });
        act(() => jest.advanceTimersByTime(1_000));
        expect(refetchAgentRuns).toHaveBeenCalledTimes(3);

        // It listens: the page attaches, and the usual poll takes over.
        rerender({ agentRuns: [agentRun] });
        act(() => jest.advanceTimersByTime(5_000));
        expect(refetchAgentRuns).toHaveBeenCalledTimes(3);
      } finally {
        jest.useRealTimers();
      }
    });

    it("reads that often for a minute per step of the start, then at the usual pace", () => {
      jest.useFakeTimers();
      try {
        const refetchAgentRuns = jest.fn();
        const { rerender } = renderHook(
          ({ agentRuns }: { agentRuns: StageAgentRun[] }) =>
            useApproveStage("2", {
              stageRun: runningStage,
              agentRuns,
              refetchAgentRuns,
            }),
          {
            notifications: createMockNotifications(),
            initialProps: {
              agentRuns: [{ ...agentRun, phase: "Pending", acpReady: false }],
            },
          }
        );
        // A pod that is never scheduled: a minute, then nothing more.
        act(() => jest.advanceTimersByTime(60_000));
        expect(refetchAgentRuns).toHaveBeenCalledTimes(59);
        act(() => jest.advanceTimersByTime(10_000));
        expect(refetchAgentRuns).toHaveBeenCalledTimes(59);

        // Its next step gets a minute of its own.
        rerender({ agentRuns: [{ ...agentRun, acpReady: false }] });
        act(() => jest.advanceTimersByTime(3_000));
        expect(refetchAgentRuns).toHaveBeenCalledTimes(62);
      } finally {
        jest.useRealTimers();
      }
    });

    it("reads on through a read slower than a second, and attaches once the agent listens", async () => {
      jest.useFakeTimers();
      try {
        // A Hub that takes 1.5 s per read: the first says the agent run
        // does not listen yet, every later one that it listens.
        let reads = 0;
        const readAgentRuns = () =>
          new Promise<StageAgentRun[]>((resolve) => {
            reads += 1;
            const listens = reads > 1;
            setTimeout(
              () =>
                resolve([
                  listens ? agentRun : { ...agentRun, acpReady: false },
                ]),
              1_500
            );
          });
        renderHook(
          () => {
            const { data, refetch } = useQuery({
              queryKey: ["slow agent runs"],
              queryFn: readAgentRuns,
            });
            return useApproveStage("2", {
              stageRun: runningStage,
              agentRuns: data ?? [],
              refetchAgentRuns: refetch,
            });
          },
          { notifications: createMockNotifications() }
        );
        await act(() => jest.advanceTimersByTimeAsync(1_600));
        expect(reads).toBe(1);
        expect(lastCall()).toEqual([]);

        // The next read starts a second later and is never cancelled.
        await act(() => jest.advanceTimersByTimeAsync(4_000));
        expect(lastCall()).toEqual([agentRun.name]);
      } finally {
        jest.useRealTimers();
      }
    });

    it("reads the agent runs at the usual pace for a stage that does not require approval", () => {
      jest.useFakeTimers();
      try {
        const refetchAgentRuns = jest.fn();
        renderHook(
          () =>
            useApproveStage("2", {
              stageRun: { ...runningStage, requiresApproval: false },
              agentRuns: [{ ...agentRun, acpReady: false }],
              refetchAgentRuns,
            }),
          { notifications: createMockNotifications() }
        );
        act(() => jest.advanceTimersByTime(5_000));
        expect(refetchAgentRuns).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
