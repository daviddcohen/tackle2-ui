import { QueryClient } from "@tanstack/react-query";

import { act, renderHook, waitFor } from "@app/test-config/test-utils";

import {
  FakeWebSocket,
  Frame,
  approved,
  cancelled,
  installFakeWebSocket,
  mintNonces,
  permissionRequest,
  resolution,
  toolCallUpdate,
} from "./__fixtures__/acp-socket";
import {
  LiveApprovalOutcome,
  LivePermissionClosure,
  LivePermissionRequest,
  LiveSessionProblem,
  liveRequestKey,
  useAcpSessions,
} from "./acp-session";

const RUN = "run-abc-act";

installFakeWebSocket();
afterEach(() => jest.useRealTimers());

/**
 * The session of `run` (the hook with that one agent run, or none while it
 * is not enabled), what it reports, and what each render showed.
 */
const renderSession = (enabled = true) => {
  const closures: LivePermissionClosure[] = [];
  const outcomes: LiveApprovalOutcome[] = [];
  const renders: {
    run: string;
    pending?: LivePermissionRequest;
    problem?: LiveSessionProblem;
    isReconnecting: boolean;
  }[] = [];
  const queryClient = new QueryClient();
  const view = renderHook(
    ({ isEnabled, run }: { isEnabled: boolean; run: string }) => {
      const live = useAcpSessions(isEnabled ? [run] : [], {
        onClosedElsewhere: (closure) => closures.push(closure),
        onApproved: (outcome) => outcomes.push(outcome),
      });
      const state = live.states.find(({ agentRun }) => agentRun === run);
      const session = {
        pending:
          live.pending != null
            ? { id: live.pending.id, title: live.pending.title }
            : undefined,
        approve: (id: string) => live.approve(liveRequestKey(run, id)),
        problem: state?.problem,
        isReconnecting: state?.isReconnecting ?? false,
        reconnect: () => live.reconnect(run),
      };
      renders.push({
        run,
        pending: session.pending,
        problem: session.problem,
        isReconnecting: session.isReconnecting,
      });
      return session;
    },
    { initialProps: { isEnabled: enabled, run: RUN }, queryClient }
  );
  return { ...view, closures, outcomes, renders, queryClient };
};

/** Dials that the relay refuses (4404: the sandbox is not there), up to `count`. */
const refusedDials = async (count: number) => {
  for (let dial = 1; dial <= count; dial++) {
    await waitFor(() => expect(FakeWebSocket.sockets).toHaveLength(dial));
    // The refusal lands and the next dial waits: 2 s, then twice as long.
    await settle();
    if (dial < count)
      act(() => jest.advanceTimersByTime(2_000 * 2 ** (dial - 1)));
  }
};

/** The page's socket once it is attached (initialize answered). */
const attached = async (index = 0) => {
  await waitFor(() =>
    expect(FakeWebSocket.sockets[index]?.sent[0]?.method).toBe("initialize")
  );
  // The harness's answer to initialize lands.
  await act(() => Promise.resolve());
  return FakeWebSocket.sockets[index];
};

/** A frame from the harness, and what the page does with it. */
const receive = (socket: FakeWebSocket, frame: Frame) =>
  act(async () => {
    socket.receive(frame);
    await Promise.resolve();
  });

/** Lets requests and frames that are on their way land. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 50)));

describe("useAcpSessions, one agent run", () => {
  it("does not attach while it is not enabled", async () => {
    const nonces = mintNonces();
    const { result } = renderSession(false);
    await settle();
    expect(nonces).toEqual([]);
    expect(FakeWebSocket.sockets).toEqual([]);
    expect(result.current.pending).toBeUndefined();
  });

  it("attaches with a fresh nonce and starts no session of its own", async () => {
    const nonces = mintNonces();
    renderSession();
    const socket = await attached();
    expect(nonces).toEqual([RUN]);
    expect(socket.url).toBe(
      `ws://localhost/hub/agentic/agentruns/${RUN}/acp?nonce=nonce-1`
    );
    expect(socket.sent).toEqual([
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: 1, clientCapabilities: {} },
      },
    ]);
  });

  it("shows a permission request and approves it once, with allow_once", async () => {
    mintNonces();
    const { result, closures } = renderSession();
    const socket = await attached();

    await receive(socket, permissionRequest("kperm-1"));
    expect(result.current.pending).toEqual({
      id: "kperm-1",
      title: "shell · echo step-1",
    });

    await act(async () => {
      expect(result.current.approve("kperm-1")).toBe(true);
    });
    expect(socket.answers).toEqual([
      {
        jsonrpc: "2.0",
        id: "kperm-1",
        result: { outcome: { outcome: "selected", optionId: "allow_once" } },
      },
    ]);
    expect(result.current.pending).toBeUndefined();

    // The harness echoes the answer to every viewer, this page included:
    // it is this page's own answer, not one from elsewhere.
    await receive(socket, resolution("kperm-1", approved));
    expect(closures).toEqual([]);
    expect(socket.answers).toHaveLength(1);
  });

  it("shows a request that was pending before the page opened", async () => {
    mintNonces();
    const first = renderSession();
    await receive(await attached(0), permissionRequest("kperm-1"));
    first.unmount();

    // A reload: the harness replays the open request on attach.
    const { result } = renderSession();
    const socket = await attached(1);
    await receive(socket, permissionRequest("kperm-1"));
    expect(result.current.pending?.id).toBe("kperm-1");
  });

  it("closes a request answered elsewhere or denied in time, and sends nothing", async () => {
    mintNonces();
    const { result, closures } = renderSession();
    const socket = await attached();

    await receive(socket, permissionRequest("kperm-1"));
    await receive(socket, resolution("kperm-1", approved));
    expect(result.current.pending).toBeUndefined();

    await receive(socket, permissionRequest("kperm-2"));
    await receive(socket, resolution("kperm-2", cancelled));
    expect(result.current.pending).toBeUndefined();

    expect(closures).toEqual(["answered", "denied"]);
    await settle();
    expect(socket.answers).toEqual([]);
  });

  it("reports no closure for a request it did not show", async () => {
    mintNonces();
    const { closures } = renderSession();
    const socket = await attached();

    await receive(
      socket,
      permissionRequest("kperm-1", "shell · rm -rf", ["reject_once"])
    );
    await receive(socket, resolution("kperm-1", approved));
    await receive(
      socket,
      permissionRequest("kperm-2", "shell · rm -rf", ["reject_once"])
    );
    await receive(socket, resolution("kperm-2", cancelled));
    expect(closures).toEqual([]);
  });

  it("says the request it approved runs once the agent reports the action", async () => {
    mintNonces();
    const { result, outcomes } = renderSession();
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));

    await act(async () => {
      result.current.approve("kperm-1");
    });
    // Sent, but the agent has not said what it did yet.
    expect(outcomes).toEqual([]);

    await receive(socket, toolCallUpdate("kperm-1", "in_progress"));
    await receive(socket, toolCallUpdate("kperm-1", "completed"));
    expect(outcomes).toEqual(["ran"]);
  });

  it("says the action did not run when the agent reports it failed", async () => {
    mintNonces();
    const { result, outcomes } = renderSession();
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));
    // Another request's report is not this one's.
    await receive(socket, toolCallUpdate("kperm-9", "in_progress"));

    await act(async () => {
      result.current.approve("kperm-1");
    });
    await receive(socket, toolCallUpdate("kperm-1", "failed"));
    expect(outcomes).toEqual(["failed"]);
  });

  it("says the approval was sent when the agent does not report it in 5 s", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    mintNonces();
    const { result, outcomes } = renderSession();
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));
    await receive(socket, permissionRequest("kperm-2"));

    await act(async () => {
      result.current.approve("kperm-1");
    });
    act(() => jest.advanceTimersByTime(4_000));
    expect(outcomes).toEqual([]);
    act(() => jest.advanceTimersByTime(1_000));
    expect(outcomes).toEqual(["unconfirmed"]);
    // A late report is not a second word.
    await receive(socket, toolCallUpdate("kperm-1", "in_progress"));
    expect(outcomes).toEqual(["unconfirmed"]);

    // A connection that drops can no longer bring the agent's word.
    await act(async () => {
      result.current.approve("kperm-2");
    });
    act(() => socket.drop());
    expect(outcomes).toEqual(["unconfirmed", "unconfirmed"]);
  });

  it("sends nothing and says so for a request that is gone", async () => {
    mintNonces();
    const { result, outcomes } = renderSession();
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));
    await receive(socket, resolution("kperm-1", approved));

    await act(async () => {
      expect(result.current.approve("kperm-1")).toBe(false);
    });
    await settle();
    expect(socket.answers).toEqual([]);
    expect(outcomes).toEqual([]);
  });

  it("says the agent's asks are denied after one timed out, until it reconnects", async () => {
    const nonces = mintNonces();
    const { result } = renderSession();
    const first = await attached(0);
    await receive(first, permissionRequest("kperm-1"));
    await receive(first, resolution("kperm-1", approved));
    expect(result.current.problem).toBeUndefined();

    // A question nobody answered in time closes with a cancel too.
    await receive(first, {
      jsonrpc: "2.0",
      id: "kask-1",
      method: "elicitation/create",
      params: {
        sessionId: "20261130_1",
        message: "Which branch?",
        requestedSchema: { type: "object", properties: {} },
      },
    });
    await receive(first, {
      jsonrpc: "2.0",
      id: "kask-1",
      result: { action: "cancel" },
    });
    expect(result.current.problem).toBe("denying");

    act(() => result.current.reconnect());
    expect(first.closedWith).toBe(1000);
    expect(result.current.isReconnecting).toBe(true);
    expect(result.current.problem).toBe("denying");
    await attached(1);
    await waitFor(() => expect(result.current.problem).toBeUndefined());
    expect(result.current.isReconnecting).toBe(false);
    expect(nonces).toEqual([RUN, RUN]);
    expect(first.answers).toEqual([]);
  });

  it("stops saying the asks are denied once the harness offers one again", async () => {
    mintNonces();
    const { result } = renderSession();
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));
    await receive(socket, resolution("kperm-1", cancelled));
    expect(result.current.problem).toBe("denying");

    // Someone attached elsewhere: the harness forwards the asks again.
    await receive(socket, permissionRequest("kperm-2"));
    expect(result.current.problem).toBeUndefined();
    expect(result.current.pending?.id).toBe("kperm-2");
  });

  it("never shows a request of the agent run it left", async () => {
    mintNonces();
    const { result, rerender, renders } = renderSession();
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));
    expect(result.current.pending?.id).toBe("kperm-1");

    rerender({ isEnabled: true, run: "run-abc-next" });
    expect(socket.closedWith).toBe(1000);
    const shown = renders.filter(({ run }) => run === "run-abc-next");
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.map(({ pending }) => pending)).toEqual(
      shown.map(() => undefined)
    );
  });

  it("drops the request when the connection drops, then attaches again", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    const nonces = mintNonces();
    const { result, queryClient } = renderSession();
    const invalidate = jest.spyOn(queryClient, "invalidateQueries");
    const first = await attached(0);
    await receive(first, permissionRequest("kperm-1"));
    expect(result.current.pending?.id).toBe("kperm-1");

    act(() => first.drop());
    expect(result.current.pending).toBeUndefined();
    // The agent runs are read again: a run that ended stops the dialing.
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["agentic", "agentRunObservability"],
    });

    act(() => jest.advanceTimersByTime(2_000));
    const second = await attached(1);
    expect(nonces).toEqual([RUN, RUN]);
    expect(second.url).toMatch(/\?nonce=nonce-2$/);
    await receive(second, permissionRequest("kperm-1"));
    expect(result.current.pending?.id).toBe("kperm-1");
    expect(first.answers).toEqual([]);
  });

  it("waits 2, 4, 8, 16 and 32 s before the re-dials", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    FakeWebSocket.onDial = (socket) => socket.drop(4404);
    mintNonces();
    renderSession();
    await waitFor(() => expect(FakeWebSocket.sockets).toHaveLength(1));

    for (const [dial, delay] of [
      [2, 2_000],
      [3, 4_000],
      [4, 8_000],
      [5, 16_000],
      [6, 32_000],
    ]) {
      await settle();
      act(() => jest.advanceTimersByTime(delay - 1_000));
      await settle();
      expect(FakeWebSocket.sockets).toHaveLength(dial - 1);
      act(() => jest.advanceTimersByTime(1_000));
      await waitFor(() => expect(FakeWebSocket.sockets).toHaveLength(dial));
    }
  });

  it("stops dialing after the sixth drop in ten minutes and says the session is lost", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    FakeWebSocket.onDial = (socket) => socket.drop(4404);
    const nonces = mintNonces();
    const { result } = renderSession();

    for (let dial = 1; dial <= 6; dial++) {
      await waitFor(() => expect(FakeWebSocket.sockets).toHaveLength(dial));
      await settle();
      if (dial < 6) {
        // Dialing again in the meantime is not a problem to show.
        expect(result.current.problem).toBeUndefined();
        act(() => jest.advanceTimersByTime(2_000 * 2 ** (dial - 1)));
      }
    }
    act(() => jest.advanceTimersByTime(10 * 60_000));
    await settle();
    expect(FakeWebSocket.sockets).toHaveLength(6);
    expect(nonces).toHaveLength(6);
    expect(result.current.problem).toBe("lost");
  });

  it("reconnects a lost session with a fresh budget", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    FakeWebSocket.onDial = (socket) => socket.drop(4404);
    mintNonces();
    const { result } = renderSession();
    await refusedDials(6);
    expect(result.current.problem).toBe("lost");

    FakeWebSocket.onDial = (socket) => socket.open();
    act(() => result.current.reconnect());
    expect(result.current.isReconnecting).toBe(true);
    const socket = await attached(6);
    await waitFor(() => expect(result.current.problem).toBeUndefined());
    expect(result.current.isReconnecting).toBe(false);

    // The budget starts again: a drop is dialed again after 2 s.
    act(() => socket.drop());
    await settle();
    expect(result.current.problem).toBeUndefined();
    act(() => jest.advanceTimersByTime(2_000));
    await attached(7);
  });

  it("keeps a reconnect with the agent run it was asked for", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    FakeWebSocket.onDial = (socket) => socket.drop(4404);
    mintNonces();
    const { result, rerender, renders } = renderSession();
    await refusedDials(6);
    expect(result.current.problem).toBe("lost");

    // The reconnect is still dialing when the page shows another agent run.
    FakeWebSocket.onDial = () => undefined;
    act(() => result.current.reconnect());
    expect(result.current.isReconnecting).toBe(true);
    rerender({ isEnabled: true, run: "run-abc-next" });
    await settle();

    const shown = renders.filter(({ run }) => run === "run-abc-next");
    expect(shown.length).toBeGreaterThan(0);
    expect(
      shown.map(({ problem, isReconnecting }) => [problem, isReconnecting])
    ).toEqual(shown.map(() => [undefined, false]));
  });

  it("says the Hub refused the session when it refuses the nonce, and dials no more", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    const nonces = mintNonces(403);
    const { result } = renderSession();
    await waitFor(() => expect(nonces).toHaveLength(1));
    await settle();
    act(() => jest.advanceTimersByTime(60_000));
    await settle();
    expect(nonces).toHaveLength(1);
    expect(FakeWebSocket.sockets).toEqual([]);
    expect(result.current.problem).toBe("refused");
  });

  it("never answers a question or a request it cannot approve", async () => {
    mintNonces();
    const { result, unmount } = renderSession();
    const socket = await attached();

    await receive(socket, {
      jsonrpc: "2.0",
      id: "kask-1",
      method: "elicitation/create",
      params: {
        sessionId: "20261130_1",
        message: "Which branch?",
        requestedSchema: { type: "object", properties: {} },
      },
    });
    await receive(
      socket,
      permissionRequest("kperm-1", "shell · rm -rf", ["reject_once"])
    );
    expect(result.current.pending).toBeUndefined();
    await act(async () => {
      expect(result.current.approve("kperm-1")).toBe(false);
    });

    unmount();
    await settle();
    expect(socket.answers).toEqual([]);
  });

  it("shows one request at a time, oldest first", async () => {
    mintNonces();
    const { result } = renderSession();
    const socket = await attached();

    await receive(socket, permissionRequest("kperm-1"));
    await receive(socket, permissionRequest("kperm-2", "shell · mvn verify"));
    expect(result.current.pending?.id).toBe("kperm-1");

    await act(async () => {
      result.current.approve("kperm-1");
    });
    expect(result.current.pending).toEqual({
      id: "kperm-2",
      title: "shell · mvn verify",
    });
  });

  it("closes the connection normally when the page leaves", async () => {
    mintNonces();
    const { unmount } = renderSession();
    const socket = await attached();
    unmount();
    expect(socket.closedWith).toBe(1000);
  });

  it("closes a connection that opens after the page left", async () => {
    // The relay has not answered the dial yet.
    FakeWebSocket.onDial = () => undefined;
    mintNonces();
    const { unmount } = renderSession();
    await waitFor(() => expect(FakeWebSocket.sockets).toHaveLength(1));
    const [socket] = FakeWebSocket.sockets;

    unmount();
    act(() => socket.open());
    await waitFor(() => expect(socket.closedWith).toBe(1000));
  });

  it("closes the connection when it is no longer enabled", async () => {
    mintNonces();
    const { result, rerender } = renderSession();
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));

    rerender({ isEnabled: false, run: RUN });
    expect(socket.closedWith).toBe(1000);
    expect(result.current.pending).toBeUndefined();
    await settle();
    expect(socket.answers).toEqual([]);
  });
});

describe("useAcpSessions, several agent runs", () => {
  const APP_1 = "run-abc-act-app-1";
  const APP_2 = "run-abc-act-app-2";
  const APP_3 = "run-abc-act-app-3";

  /** The sessions of `runs`, and what they report. */
  const renderSessions = (runs: string[]) => {
    const closures: LivePermissionClosure[] = [];
    const view = renderHook(
      ({ names }: { names: string[] }) =>
        useAcpSessions(names, {
          onClosedElsewhere: (closure) => closures.push(closure),
        }),
      { initialProps: { names: runs }, queryClient: new QueryClient() }
    );
    return { ...view, closures };
  };

  /** The socket dialed for `run`, once it is attached. */
  const socketOf = async (run: string) => {
    await waitFor(() =>
      expect(
        FakeWebSocket.sockets.find(
          (socket) =>
            socket.url.includes(`/agentruns/${run}/acp`) &&
            socket.sent[0]?.method === "initialize"
        )
      ).toBeDefined()
    );
    await act(() => Promise.resolve());
    return FakeWebSocket.sockets.filter((socket) =>
      socket.url.includes(`/agentruns/${run}/acp`)
    )[0];
  };

  it("attaches to each agent run with its own nonce", async () => {
    const nonces = mintNonces();
    renderSessions([APP_1, APP_2]);
    await socketOf(APP_1);
    await socketOf(APP_2);
    expect([...nonces].sort()).toEqual([APP_1, APP_2]);
    expect(FakeWebSocket.sockets).toHaveLength(2);
  });

  it("shows the oldest request across the sessions and answers it in its own session only", async () => {
    mintNonces();
    const { result } = renderSessions([APP_1, APP_2]);
    const first = await socketOf(APP_1);
    const second = await socketOf(APP_2);

    // Each harness counts from kperm-1: the ids are the same.
    await receive(second, permissionRequest("kperm-1", "shell · mvn verify"));
    await receive(first, permissionRequest("kperm-1", "shell · rm -rf"));
    expect(result.current.pending).toEqual({
      agentRun: APP_2,
      key: liveRequestKey(APP_2, "kperm-1"),
      id: "kperm-1",
      title: "shell · mvn verify",
    });

    await act(async () => {
      expect(result.current.approve(liveRequestKey(APP_2, "kperm-1"))).toBe(
        true
      );
    });
    expect(second.answers).toEqual([
      {
        jsonrpc: "2.0",
        id: "kperm-1",
        result: { outcome: { outcome: "selected", optionId: "allow_once" } },
      },
    ]);
    expect(first.answers).toEqual([]);
    // The other agent run's request shows next.
    expect(result.current.pending).toMatchObject({
      agentRun: APP_1,
      id: "kperm-1",
      title: "shell · rm -rf",
    });
  });

  it("lists every request the page can approve across the sessions, oldest first", async () => {
    mintNonces();
    const { result } = renderSessions([APP_1, APP_2]);
    const first = await socketOf(APP_1);
    const second = await socketOf(APP_2);

    await receive(second, permissionRequest("kperm-1", "shell · mvn verify"));
    await receive(first, permissionRequest("kperm-1", "shell · rm -rf"));
    await receive(second, permissionRequest("kperm-2", "shell · git push"));
    expect(
      result.current.requests.map(({ agentRun, id }) => [agentRun, id])
    ).toEqual([
      [APP_2, "kperm-1"],
      [APP_1, "kperm-1"],
      [APP_2, "kperm-2"],
    ]);

    // A request the page answers leaves the list; the others keep their order.
    await act(async () => {
      result.current.approve(liveRequestKey(APP_1, "kperm-1"));
    });
    expect(result.current.requests.map(({ key }) => key)).toEqual([
      liveRequestKey(APP_2, "kperm-1"),
      liveRequestKey(APP_2, "kperm-2"),
    ]);
  });

  it("closes a request in its own session only when another session's has the same id", async () => {
    mintNonces();
    const { result, closures } = renderSessions([APP_1, APP_2]);
    const first = await socketOf(APP_1);
    const second = await socketOf(APP_2);
    await receive(first, permissionRequest("kperm-1"));
    await receive(second, permissionRequest("kperm-1"));

    await receive(first, resolution("kperm-1", approved));
    expect(closures).toEqual(["answered"]);
    expect(result.current.pending?.agentRun).toBe(APP_2);
    // Nothing is left to approve in the first session.
    await act(async () => {
      expect(result.current.approve(liveRequestKey(APP_1, "kperm-1"))).toBe(
        false
      );
    });
    expect(first.answers).toEqual([]);
    expect(second.answers).toEqual([]);
  });

  it("leaves the other sessions as they are when an agent run joins or leaves", async () => {
    const nonces = mintNonces();
    const { result, rerender } = renderSessions([APP_1]);
    const first = await socketOf(APP_1);
    await receive(first, permissionRequest("kperm-1"));

    rerender({ names: [APP_1, APP_2] });
    const second = await socketOf(APP_2);
    expect(first.closedWith).toBeUndefined();
    expect(result.current.pending?.agentRun).toBe(APP_1);

    rerender({ names: [APP_2, APP_3] });
    await socketOf(APP_3);
    expect(first.closedWith).toBe(1000);
    expect(second.closedWith).toBeUndefined();
    expect(result.current.pending).toBeUndefined();
    expect(nonces).toEqual([APP_1, APP_2, APP_3]);
    expect(first.answers).toEqual([]);
  });

  it("keeps each session's problem and reconnect to itself", async () => {
    mintNonces();
    const { result } = renderSessions([APP_1, APP_2]);
    const first = await socketOf(APP_1);
    const second = await socketOf(APP_2);
    await receive(second, permissionRequest("kperm-1"));
    await receive(second, resolution("kperm-1", cancelled));
    expect(result.current.states).toEqual([
      {
        agentRun: APP_1,
        problem: undefined,
        isReconnecting: false,
        hasRequest: false,
        hasQuestion: false,
      },
      {
        agentRun: APP_2,
        problem: "denying",
        isReconnecting: false,
        hasRequest: false,
        hasQuestion: false,
      },
    ]);

    act(() => result.current.reconnect(APP_2));
    expect(second.closedWith).toBe(1000);
    expect(first.closedWith).toBeUndefined();
    await waitFor(() => expect(FakeWebSocket.sockets).toHaveLength(3));
    await waitFor(() =>
      expect(result.current.states.map(({ problem }) => problem)).toEqual([
        undefined,
        undefined,
      ])
    );
  });

  it("forgets the reconnect of an agent run that leaves, so it comes back without one", async () => {
    mintNonces();
    const { result, rerender } = renderSessions([APP_1, APP_2]);
    await socketOf(APP_1);
    const second = await socketOf(APP_2);
    await receive(second, permissionRequest("kperm-1"));
    await receive(second, resolution("kperm-1", cancelled));

    // The reconnect is still dialing when the agent run leaves the list
    // (it stopped listening for a moment), then comes back.
    FakeWebSocket.onDial = () => undefined;
    act(() => result.current.reconnect(APP_2));
    expect(result.current.states[1]).toMatchObject({
      problem: "denying",
      isReconnecting: true,
    });
    rerender({ names: [APP_1] });
    rerender({ names: [APP_1, APP_2] });
    await settle();
    expect(result.current.states[1]).toEqual({
      agentRun: APP_2,
      problem: undefined,
      isReconnecting: false,
      hasRequest: false,
      hasQuestion: false,
    });
  });

  it("says which session holds a question, until it closes", async () => {
    mintNonces();
    const { result } = renderSessions([APP_1, APP_2]);
    await socketOf(APP_1);
    const second = await socketOf(APP_2);
    await receive(second, {
      jsonrpc: "2.0",
      id: "kask-1",
      method: "elicitation/create",
      params: {
        sessionId: "20261130_1",
        message: "Which branch?",
        requestedSchema: { type: "object", properties: {} },
      },
    });
    expect(
      result.current.states.map(({ agentRun, hasQuestion }) => [
        agentRun,
        hasQuestion,
      ])
    ).toEqual([
      [APP_1, false],
      [APP_2, true],
    ]);
    expect(result.current.pending).toBeUndefined();

    await receive(second, {
      jsonrpc: "2.0",
      id: "kask-1",
      result: { action: "cancel" },
    });
    expect(result.current.states[1]).toMatchObject({
      hasQuestion: false,
      problem: "denying",
    });
    expect(second.answers).toEqual([]);
  });

  it("closes every connection when the page leaves", async () => {
    mintNonces();
    const { unmount } = renderSessions([APP_1, APP_2]);
    const first = await socketOf(APP_1);
    const second = await socketOf(APP_2);
    unmount();
    expect(first.closedWith).toBe(1000);
    expect(second.closedWith).toBe(1000);
  });
});
