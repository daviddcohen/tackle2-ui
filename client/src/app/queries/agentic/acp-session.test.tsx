import { HttpResponse, http } from "msw/http";

import { TranscriptEntry } from "@app/agentic";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  FakeWebSocket,
  Frame,
  agentQuestion,
  approved,
  installFakeWebSocket,
  mintNonces,
  permissionRequest,
  recordedRunUpdates,
  resolution,
  toolCallUpdate,
} from "./__fixtures__/acp-socket";
import { useAcpSession } from "./acp-session";

const RUN = "run-abc-act";

installFakeWebSocket();
beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: true });
});
afterEach(() => {
  jest.useRealTimers();
});

const renderSession = () => {
  const onApproved = jest.fn();
  const onClosedElsewhere = jest.fn();
  const onQuestionClosed = jest.fn();
  const view = renderHook(
    ({ run, isLive }) =>
      useAcpSession(run, {
        isLive,
        onApproved,
        onClosedElsewhere,
        onQuestionClosed,
      }),
    { initialProps: { run: RUN, isLive: true } }
  );
  return { ...view, onApproved, onClosedElsewhere, onQuestionClosed };
};

/** The `index`th socket the page dialed, once it is attached. */
const attached = async (index = 0) => {
  await waitFor(() =>
    expect(FakeWebSocket.sockets[index]?.sent[0]?.method).toBe("initialize")
  );
  await act(() => Promise.resolve());
  return FakeWebSocket.sockets[index];
};

/** Frames from the harness, and what the page does with them. */
const receive = (socket: FakeWebSocket, ...frames: Frame[]) =>
  act(async () => {
    frames.forEach((frame) => socket.receive(frame));
    await Promise.resolve();
  });

/** The connection drops, and the page's next dial attaches. */
const dropAndReattach = async (index = 0) => {
  act(() => FakeWebSocket.sockets[index].drop());
  act(() => jest.advanceTimersByTime(2_000));
  return attached(index + 1);
};

describe("a live session", () => {
  it("attaches with a nonce of its own, and starts no session", async () => {
    const nonces = mintNonces();
    renderSession();
    const socket = await attached();
    expect(nonces).toEqual([RUN]);
    expect(socket.url).toMatch(`/hub/agentic/agentruns/${RUN}/acp?nonce=`);
    expect(socket.sent.map(({ method }) => method)).toEqual(["initialize"]);
  });

  it("offers what was open again after a drop", async () => {
    mintNonces();
    const { result } = renderSession();
    const first = await attached();
    await receive(first, permissionRequest("kperm-1"));
    expect(result.current.requests).toHaveLength(1);

    FakeWebSocket.openAsks = [permissionRequest("kperm-1")];
    act(() => first.drop());
    expect(result.current).toMatchObject({ requests: [], isAttached: false });
    act(() => jest.advanceTimersByTime(2_000));
    await attached(1);
    expect(result.current.requests).toHaveLength(1);
    expect(first.answers).toEqual([]);
  });

  it("dials again at once when a connection that worked is cut, however often", async () => {
    mintNonces();
    const { result } = renderSession();
    // A proxy that closes idle connections: more cuts than failed dials are allowed.
    for (let cut = 0; cut < 7; cut++) {
      const socket = await attached(cut);
      act(() => jest.advanceTimersByTime(30_000));
      act(() => socket.drop());
      expect(result.current.problem).toBeUndefined();
      act(() => jest.advanceTimersByTime(0));
      // After a failed dial the next one waits for seconds. The default limit
      // would hide such a delay here.
      await waitFor(() => expect(FakeWebSocket.sockets).toHaveLength(cut + 2), {
        timeout: 500,
      });
    }
    await attached(7);
    expect(result.current.isAttached).toBe(true);
  });

  it("stops quietly when the agent run was deleted", async () => {
    const nonces = mintNonces(404);
    server.use(
      http.get(
        "*/hub/agentic/agentruns/:name",
        () => new HttpResponse(null, { status: 404 })
      )
    );
    const { result } = renderSession();
    await waitFor(() => expect(nonces).toHaveLength(1));
    await act(() => jest.advanceTimersByTimeAsync(60_000));
    expect(nonces).toHaveLength(1);
    expect(FakeWebSocket.sockets).toEqual([]);
    expect(result.current.problem).toBeUndefined();
  });
});

describe("the agent's requests and questions", () => {
  it("are listed oldest first, in whatever order they come back", async () => {
    mintNonces();
    FakeWebSocket.openAsks = [
      permissionRequest("kperm-10"),
      permissionRequest("kperm-9"),
      agentQuestion("kask-12", "Which port?"),
      agentQuestion("kask-11", "Which database?"),
    ];
    const { result } = renderSession();
    await attached();
    expect(result.current.requests.map(({ id }) => id)).toEqual([
      `${RUN} kperm-9`,
      `${RUN} kperm-10`,
    ]);
    expect(result.current.question?.message).toBe("Which database?");
  });

  it("are never answered on their own, nor once closed", async () => {
    mintNonces();
    const { result, unmount } = renderSession();
    const socket = await attached();
    await receive(
      socket,
      agentQuestion("kask-1", "Which branch?"),
      // One that this page cannot approve is not shown.
      permissionRequest("kperm-1", "shell · rm -rf", ["reject_once"]),
      permissionRequest("kperm-2"),
      resolution("kperm-2", approved)
    );
    expect(result.current.requests).toEqual([]);
    act(() => {
      expect(result.current.approve(`${RUN} kperm-1`)).toBe(false);
      expect(result.current.approve(`${RUN} kperm-2`)).toBe(false);
    });

    unmount();
    await act(() => jest.advanceTimersByTimeAsync(1_000));
    expect(socket.closedWith).toBe(1000);
    expect(socket.answers).toEqual([]);
  });

  it("go with their agent run: the next one shows none of them", async () => {
    mintNonces();
    const { result, rerender } = renderSession();
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));

    rerender({ run: "run-abc-next", isLive: true });
    expect(result.current.requests).toEqual([]);
    expect(socket.closedWith).toBe(1000);
    act(() => expect(result.current.approve(`${RUN} kperm-1`)).toBe(false));
  });

  it("say what became of an approval: it failed, or no word came in 5 s", async () => {
    mintNonces();
    const { result, onApproved } = renderSession();
    const socket = await attached();
    await receive(
      socket,
      permissionRequest("kperm-1"),
      permissionRequest("kperm-2")
    );
    await act(async () => void result.current.approve(`${RUN} kperm-1`));
    await receive(socket, toolCallUpdate("kperm-1", "failed"));
    expect(onApproved.mock.calls).toEqual([["failed"]]);

    await act(async () => void result.current.approve(`${RUN} kperm-2`));
    act(() => jest.advanceTimersByTime(5_000));
    expect(onApproved.mock.calls).toEqual([["failed"], ["unconfirmed"]]);
  });

  it("report a question that closed while the connection was down, once", async () => {
    mintNonces();
    const { result, onQuestionClosed } = renderSession();
    await receive(await attached(), agentQuestion("kask-1", "Which branch?"));
    await dropAndReattach();
    expect(result.current.question).toBeUndefined();
    expect(onQuestionClosed.mock.calls).toEqual([["unseen"]]);
  });
});

describe("the live transcript", () => {
  const updateOf = (frame: Frame) => (frame.params as { update: Frame }).update;

  /** Each entry's kind and words. */
  const shown = (transcript: readonly TranscriptEntry[]) =>
    transcript.map((entry) => {
      if (entry.kind === "toolCall") return `${entry.title} (${entry.status})`;
      return entry.kind === "status" ? entry.text : entry.kind;
    });

  it("marks the gap after a drop, and repeats nothing the harness sends again", async () => {
    mintNonces();
    const { result } = renderSession();
    const notice: Frame = {
      jsonrpc: "2.0",
      method: "_goose/unstable/session/update",
      params: {
        sessionId: "20261130_1",
        update: {
          sessionUpdate: "status_message",
          status: { type: "notice", message: "no Maven proxy" },
        },
      },
    };
    // The harness's latest plan, push and notices come again on every attach.
    const push = recordedRunUpdates.find(
      (frame) => updateOf(frame).toolCallId === "harness-push-1"
    )!;
    const replayed = [recordedRunUpdates[0], notice, push];
    await receive(await attached(), ...replayed);
    const before = shown(result.current.transcript);
    expect(before).toEqual([
      "plan",
      "no Maven proxy",
      "git push to branch echo-check (final) (inProgress)",
    ]);

    FakeWebSocket.onDial = (socket) => {
      socket.open();
      replayed.forEach((frame) => socket.receive(frame));
    };
    await dropAndReattach();
    expect(shown(result.current.transcript)).toEqual([...before, "gap"]);
  });

  it("shows a tool call waiting while a request for it is open", async () => {
    mintNonces();
    const { result } = renderSession();
    const socket = await attached();
    const call = recordedRunUpdates.find(
      (frame) => updateOf(frame).sessionUpdate === "tool_call"
    )!;
    const ask = permissionRequest("kperm-1");
    ask.params.toolCall.toolCallId = String(updateOf(call).toolCallId);
    await receive(socket, call, ask);
    expect(shown(result.current.transcript)).toEqual([
      "shell · echo step-1 (pending)",
    ]);
    await receive(socket, resolution("kperm-1", approved));
    expect(shown(result.current.transcript)).toEqual([
      "shell · echo step-1 (inProgress)",
    ]);
  });

  it("stays with its agent run, for when the page shows it again", async () => {
    mintNonces();
    const { result, rerender } = renderSession();
    await receive(await attached(), recordedRunUpdates[0]);
    rerender({ run: "run-abc-other", isLive: true });
    expect(result.current.transcript).toEqual([]);
    rerender({ run: RUN, isLive: false });
    expect(shown(result.current.transcript)).toEqual(["plan"]);
  });
});
