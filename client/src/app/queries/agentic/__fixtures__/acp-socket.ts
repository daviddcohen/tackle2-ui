/**
 * A stand-in for the Hub's ACP relay: a fake WebSocket that the test drives,
 * and the nonce route. The harness's frames were recorded on a real Hub, with
 * simpler names and texts put in.
 */
import { HttpResponse, http } from "msw/http";

import { GOOSE_UPDATE_METHOD } from "@app/api/agentic/acp";
import { server } from "@mocks/server";

import recordedAsk from "./acp-recorded-ask.json";
import recordedRun from "./acp-recorded-run.json";

export type Frame = Record<string, unknown>;

/**
 * Every frame one page received after it attached to a run's session
 * through a real Hub (goose 1.55.0; the harness's answer to `initialize`
 * left out, as `FakeWebSocket` gives its own): the harness's plan on
 * attach, then for each of four `echo` steps a tool call, the plan, usage and
 * a permission request (two approved by another page, the third cancelled
 * after the harness's timeout, the fourth denied without being offered), the
 * agent's last message, the push and the stage's outcome.
 */
const recordedRunFrames: readonly Frame[] = recordedRun;

/**
 * Every frame one page received after it attached to a run's session
 * through a real Hub when the agent asked a question (goose 1.62.0,
 * `HARNESS_HITL_ASK=on`; the harness's answer to `initialize` left out): the
 * plan, the `ask_user` tool call with the question in its
 * `rawInput`, usage, the question (`elicitation/create` `kask-1`), its
 * cancel after the harness's 3 minutes, the push and the run's outcome.
 */
export const recordedAskFrames: readonly Frame[] = recordedAsk;

/** The question of `recordedAskFrames`, in the agent's words. */
export const RECORDED_QUESTION = "Should I go on?";

/** The recorded run's updates only, without its asks: a stage without approval. */
export const recordedRunUpdates = recordedRunFrames.filter(
  (frame) =>
    frame.method === "session/update" || frame.method === GOOSE_UPDATE_METHOD
);

/**
 * Records what the page sends. It answers `initialize` as the harness does,
 * with the `openAsks` first. `onDial` decides whether a connection opens.
 */
export class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static sockets: FakeWebSocket[] = [];
  static openAsks: Frame[] = [];
  static onDial: (socket: FakeWebSocket) => void = (socket) => socket.open();

  readyState = FakeWebSocket.CONNECTING;
  readonly sent: Frame[] = [];
  /** The code of the page's own close. */
  closedWith?: number;
  private listeners = new Map<string, ((event: unknown) => void)[]>();

  constructor(readonly url: string) {
    FakeWebSocket.sockets.push(this);
    void Promise.resolve().then(() => FakeWebSocket.onDial(this));
  }

  addEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(data: string) {
    const frame = JSON.parse(data) as Frame;
    this.sent.push(frame);
    if (frame.method === "initialize") {
      FakeWebSocket.openAsks.forEach((ask) => this.receive(ask));
      this.receive({
        jsonrpc: "2.0",
        id: frame.id,
        result: { protocolVersion: 1, agentCapabilities: {} },
      });
    }
  }

  close(code?: number) {
    // As in a browser, closing a closed socket does nothing.
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.closedWith = code;
    this.readyState = FakeWebSocket.CLOSED;
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.emit("open", {});
  }

  receive(frame: Frame) {
    this.emit("message", { data: JSON.stringify(frame) });
  }

  /** The relay closes the connection (before it opens: a refused dial). */
  drop(code = 1006) {
    this.readyState = FakeWebSocket.CLOSED;
    this.emit("close", { code, reason: "" });
  }

  /** What the page sent besides `initialize`: its answers. */
  get answers() {
    return this.sent.filter((frame) => frame.method !== "initialize");
  }

  private emit(type: string, event: unknown) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

/** A permission request as the harness sends it (recorded on a real Hub). */
export const permissionRequest = (
  id: string,
  title = "shell · echo step-1",
  kinds = ["allow_always", "allow_once", "reject_once", "reject_always"],
  rawInput: Frame = { command: "echo step-1" }
) => ({
  jsonrpc: "2.0",
  id,
  method: "session/request_permission",
  params: {
    sessionId: "20261130_1",
    toolCall: {
      toolCallId: `call_${id}`,
      kind: "other",
      status: "pending",
      title,
      rawInput,
    },
    options: kinds.map((kind) => ({ optionId: kind, name: kind, kind })),
  },
});

/**
 * The harness's broadcast that a request closed: answered, or cancelled because
 * nobody answered in time.
 */
export const resolution = (id: string, outcome: Frame) => ({
  jsonrpc: "2.0",
  id,
  result: { outcome },
});
export const approved = { outcome: "selected", optionId: "allow_once" };
export const rejected = { outcome: "selected", optionId: "reject_once" };
export const cancelled = { outcome: "cancelled" };

/**
 * A question of the agent as the harness sends it, with the one required text
 * field that its ask_user tool always asks for.
 */
export const agentQuestion = (id: string, message: string) => ({
  jsonrpc: "2.0",
  id,
  method: "elicitation/create",
  params: {
    mode: "form",
    sessionId: "20261209_1",
    message,
    requestedSchema: {
      type: "object",
      properties: {
        answer: { type: "string", title: "Answer", description: message },
      },
      required: ["answer"],
    },
  },
});

/**
 * The harness's broadcast that a question closed: answered, or cancelled because
 * nobody answered in time.
 */
export const questionClosed = (id: string, result: Frame) => ({
  jsonrpc: "2.0",
  id,
  result,
});

/**
 * The agent's report on the tool call of request `id`: it runs (an approved
 * request), it ran, or it failed (a denied request reports only that).
 */
export const toolCallUpdate = (
  id: string,
  status: "in_progress" | "completed" | "failed"
) => ({
  jsonrpc: "2.0",
  method: "session/update",
  params: {
    sessionId: "20261130_1",
    update: {
      sessionUpdate: "tool_call_update",
      toolCallId: `call_${id}`,
      status,
    },
  },
});

/**
 * Answers each request for a nonce with `status`, and returns the names of the
 * agent runs that they were for.
 */
export const mintNonces = (status = 201) => {
  const runs: string[] = [];
  server.use(
    http.post("*/hub/agentic/agentruns/:name/acp/nonce", ({ params }) => {
      runs.push(params.name as string);
      return status === 201
        ? HttpResponse.json(`nonce-${runs.length}`, { status: 201 })
        : new HttpResponse(null, { status });
    })
  );
  return runs;
};

/**
 * Puts `FakeWebSocket` in place of the WebSocket for each test of the
 * file, with no sockets and every dial opening.
 */
export const installFakeWebSocket = () => {
  const { WebSocket: realWebSocket } = globalThis;
  beforeEach(() => {
    FakeWebSocket.sockets = [];
    FakeWebSocket.openAsks = [];
    FakeWebSocket.onDial = (socket) => socket.open();
    (globalThis as { WebSocket: unknown }).WebSocket = FakeWebSocket;
  });
  afterEach(() => {
    globalThis.WebSocket = realWebSocket;
  });
};
