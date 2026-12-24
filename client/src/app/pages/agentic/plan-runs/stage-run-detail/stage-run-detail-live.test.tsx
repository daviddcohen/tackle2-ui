/**
 * The stage page while its agent runs: the agent's requests, its questions
 * and what it does, over the live session with the agent run.
 */
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import { PlanRun, StageAgentRun, StageRun } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  FakeWebSocket,
  Frame,
  RECORDED_QUESTION,
  agentQuestion,
  approved,
  cancelled,
  installFakeWebSocket,
  mintNonces,
  permissionRequest,
  questionClosed,
  recordedAskFrames,
  recordedRunUpdates,
  rejected,
  resolution,
  toolCallUpdate,
} from "@app/queries/agentic/__fixtures__/acp-socket";
import { recordAgenticWrites } from "@app/test-config/agentic-stubs";
import {
  withCapabilities,
  withoutCapabilities,
} from "@app/test-config/capabilities";
import {
  act,
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  RUN_NAME,
  agentRunOf,
  fact,
  resetTranscript,
  run,
  stage,
  useAgentRuns as serveAgentRuns,
  useRun as serveRun,
} from "./__fixtures__/stage-page";
import StageRunDetail from "./stage-run-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.mock("@monaco-editor/react", () =>
  jest.requireActual("@app/test-config/fake-monaco-editor")
);
jest.mock("@patternfly/react-log-viewer", () =>
  jest.requireActual("@app/test-config/fake-log-viewer")
);

const mockGrantedScopes = { all: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.all,
}));

installFakeWebSocket();

beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: true });
  // With every capability off, approvals and the transcript are in the live
  // session only.
  withoutCapabilities();
  mockGrantedScopes.all = true;
  resetTranscript();
});
afterEach(() => jest.useRealTimers());

const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

const AGENT_RUN = `${RUN_NAME}-stage-1`;
const listening: Partial<StageAgentRun> = { acpReady: true };

/** A run whose first stage is `overrides`, by default running. */
const runWith = (overrides: Partial<StageRun>): PlanRun =>
  run(
    [
      stage(1, "Prepare proposal", "Running", {
        startedAt: "2026-11-10T10:06:00Z",
        ...overrides,
      }),
      stage(2, "Migrate", "Pending"),
    ],
    "Running"
  );
const inApproveMode = runWith({ requiresApproval: true });
const mayAsk = runWith({ asksQuestions: true });

/** Opens the page of stage 1, and gives the toasts it shows. */
const openStage = (
  planRun: PlanRun,
  agentRun: Partial<StageAgentRun> = listening,
  search = ""
) => {
  serveRun(planRun);
  serveAgentRuns([agentRunOf("1", agentRun)]);
  const notifications = createMockNotifications();
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter
        initialEntries={[`/plan-runs/${RUN_NAME}/stages/1${search}`]}
      >
        <Routes>
          <Route path={DevPaths.stageRunDetails} element={<StageRunDetail />} />
        </Routes>
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return () =>
    notifications.pushNotification.mock.calls.map(([toast]) => toast.title);
};

/** The `index`th socket the page dialed, once it is attached. */
const attached = async (index = 0) => {
  await waitFor(() =>
    expect(FakeWebSocket.sockets[index]?.sent[0]?.method).toBe("initialize")
  );
  return FakeWebSocket.sockets[index];
};

const receive = (socket: FakeWebSocket, ...frames: Frame[]) =>
  act(async () => frames.forEach((frame) => socket.receive(frame)));

/** Moves the clock a second at a time, so that each answer of the Hub lands. */
const wait = async (seconds: number) => {
  for (let second = 0; second < seconds; second++)
    await act(() => jest.advanceTimersByTimeAsync(1_000));
};

const alert = (title: string | RegExp) =>
  screen.queryByRole("heading", {
    name: (name) =>
      /^(Info|Warning|Danger) alert: /.test(name) &&
      (typeof title === "string" ? name.endsWith(title) : title.test(name)),
  });
const approvalAlert = () => alert("Prepare proposal needs approval");
const questionAlert = () => alert("The agent asked a question");

const clickApprove = () =>
  user.click(screen.getByRole("button", { name: "Approve and continue" }));
const confirmApprove = () =>
  user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Approve and continue",
    })
  );

/** The answer the page sends when the user approves a request. */
const approvalOf = (id: string) => ({
  jsonrpc: "2.0",
  id,
  result: { outcome: approved },
});

/** Focus went to the status line when the alert that had it closed. */
const expectStatusLineFocused = () =>
  waitFor(() =>
    expect(document.activeElement).toHaveTextContent(/Stage 1 of 2/)
  );

describe("the agent's requests", () => {
  it("are approved in the live session, and reported once the action runs", async () => {
    const nonces = mintNonces();
    const toasts = openStage(inApproveMode);
    const socket = await attached();
    expect(nonces).toEqual([AGENT_RUN]);

    await receive(socket, permissionRequest("kperm-1", "shell · mvn verify"));
    expect(approvalAlert()).toBeVisible();
    expect(
      screen.getByText(
        "Prepare proposal Agent asks to continue with: shell · mvn verify"
      )
    ).toBeVisible();
    await clickApprove();
    expect(socket.answers).toEqual([]);
    await confirmApprove();
    expect(socket.answers).toEqual([approvalOf("kperm-1")]);
    expect(approvalAlert()).toBeNull();

    expect(toasts()).toEqual([]);
    await receive(socket, toolCallUpdate("kperm-1", "in_progress"));
    // Its broadcast comes back to this page too: no second toast.
    await receive(socket, resolution("kperm-1", approved));
    expect(toasts()).toEqual(["Request approved"]);
  });

  it("are reported as not run when the approved action fails", async () => {
    mintNonces();
    const toasts = openStage(inApproveMode);
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));
    await clickApprove();
    await confirmApprove();
    await receive(socket, toolCallUpdate("kperm-1", "failed"));
    expect(toasts()).toEqual(["Action did not run"]);
  });

  it("are denied once confirmed, and only where the agent takes a denial", async () => {
    mintNonces();
    const toasts = openStage(inApproveMode);
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));
    await user.click(screen.getByRole("button", { name: "Deny" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("region", { name: "Command" })).toBeVisible();
    expect(socket.answers).toEqual([]);
    await user.click(dialog.getByRole("button", { name: "Deny" }));
    expect(socket.answers).toEqual([
      { jsonrpc: "2.0", id: "kperm-1", result: { outcome: rejected } },
    ]);
    expect(toasts()).toEqual(["Denial sent"]);

    await receive(
      socket,
      permissionRequest("kperm-2", "shell · ls", ["allow_once"])
    );
    expect(approvalAlert()).toBeVisible();
    expect(screen.queryByRole("button", { name: "Deny" })).toBeNull();
  });

  it("are not the stage's approval, where the Hub has both", async () => {
    withCapabilities({ stageApproval: true, agentRunTranscript: true });
    const writes = recordAgenticWrites(server, "planRuns", {
      decide: () => undefined,
    });
    mintNonces();
    openStage(mayAsk);
    const socket = await attached();
    await receive(socket, permissionRequest("kperm-1"));
    // Reject would fail the stage.
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    await clickApprove();
    await confirmApprove();
    expect(socket.answers).toEqual([approvalOf("kperm-1")]);
    expect(writes.decide ?? []).toEqual([]);
  });

  it.each([
    [
      "command",
      "shell",
      { command: "mvn verify\necho \u202e hs" },
      "Command",
      "mvn verify echo <U+202E> hs",
    ],
    [
      "edit",
      "edit",
      { path: "pom.xml", before: "old\n", after: "new\u200b" },
      "Diff of pom.xml",
      // The last line break goes too.
      "-old - +new<U+200B>",
    ],
    [
      "file write",
      "write",
      // goose ignores the command, but passes it on.
      { path: "pom.xml", content: "new", command: "mvn -v" },
      "Diff of pom.xml",
      "+new",
    ],
  ])(
    "show the whole %s, with its hidden characters, also in the confirm",
    async (kind, tool, rawInput, name, text) => {
      mintNonces();
      openStage(inApproveMode);
      const socket = await attached();
      await receive(
        socket,
        permissionRequest("kperm-1", `${tool} · cut…`, undefined, rawInput)
      );
      expect(screen.getByRole("region", { name })).toHaveTextContent(text);
      await clickApprove();
      const dialog = within(screen.getByRole("dialog"));
      expect(dialog.getByRole("region", { name })).toHaveTextContent(text);
      // The request does not say whether a write replaces a file.
      expect(
        dialog.queryAllByText("Replaces the whole file if it exists.")
      ).toHaveLength(kind === "file write" ? 1 : 0);
    }
  );

  it("say when a file write leaves the file empty", async () => {
    mintNonces();
    openStage(inApproveMode);
    const socket = await attached();
    await receive(
      socket,
      permissionRequest("kperm-1", "write · pom.xml", undefined, {
        path: "pom.xml",
        content: "",
      })
    );
    expect(screen.getByText("The file will be empty.")).toBeVisible();
  });

  it("show one at a time, with the way to the next", async () => {
    mintNonces();
    openStage(inApproveMode);
    const socket = await attached();
    await receive(
      socket,
      permissionRequest("kperm-1", "shell · mvn verify"),
      permissionRequest("kperm-2", "shell · git push")
    );
    expect(screen.getByText(/with: shell · mvn verify$/)).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Show next request (1 more)" })
    );
    expect(screen.getByText(/with: shell · git push$/)).toBeVisible();
    await clickApprove();
    await confirmApprove();
    expect(socket.answers).toEqual([approvalOf("kperm-2")]);
    expect(screen.getByText(/with: shell · mvn verify$/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Show next/ })).toBeNull();
  });

  it("close their open confirm when another session answers, and nothing is sent for the next one", async () => {
    mintNonces();
    const toasts = openStage(inApproveMode);
    const socket = await attached();
    await receive(
      socket,
      permissionRequest("kperm-1", "shell · mvn verify"),
      permissionRequest("kperm-2", "shell · rm -rf")
    );
    await clickApprove();
    expect(screen.getByRole("dialog")).toBeVisible();

    await receive(socket, resolution("kperm-1", approved));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(/with: shell · rm -rf$/)).toBeVisible();
    expect(toasts()).toEqual(["Request answered"]);

    await receive(socket, resolution("kperm-2", approved));
    expect(approvalAlert()).toBeNull();
    expect(socket.answers).toEqual([]);
  });

  it("are denied after one that nobody answered, until Reconnect", async () => {
    mintNonces();
    const toasts = openStage(inApproveMode);
    const first = await attached();
    await receive(first, permissionRequest("kperm-1"));
    await receive(first, resolution("kperm-1", cancelled));
    expect(approvalAlert()).toBeNull();
    expect(alert("Agent requests denied")).toBeVisible();
    expect(toasts()).toEqual(["Request denied"]);

    await user.click(screen.getByRole("button", { name: "Reconnect" }));
    await attached(1);
    await waitFor(() => expect(alert("Agent requests denied")).toBeNull());
    expect(first.closedWith).toBe(1000);
    expect(first.answers).toEqual([]);
    await expectStatusLineFocused();
  });

  it("are no longer said to be denied once the user approves one", async () => {
    mintNonces();
    openStage(inApproveMode);
    const socket = await attached();
    await receive(
      socket,
      permissionRequest("kperm-1"),
      permissionRequest("kperm-2")
    );
    await receive(socket, resolution("kperm-1", cancelled));
    // The warning does not show while a request waits for the user.
    await clickApprove();
    await confirmApprove();
    expect(socket.answers).toEqual([approvalOf("kperm-2")]);
    expect(alert("Agent requests denied")).toBeNull();
  });
});

describe("the live session", () => {
  it("opens as soon as the agent listens, not before", async () => {
    const nonces = mintNonces();
    openStage(inApproveMode, { acpReady: false });
    await waitFor(() => expect(fact("Pod")).toHaveTextContent(AGENT_RUN));
    await wait(2);
    expect(nonces).toEqual([]);
    serveAgentRuns([agentRunOf("1", listening)]);
    // The harness denies what the agent asks until then: the page reads the
    // agent run every second, not every five. A longer wait would hide that.
    await wait(1);
    await waitFor(() => expect(FakeWebSocket.sockets).toHaveLength(1), {
      timeout: 1000,
    });
  });

  it("is not opened for a user who may not, and there is no Transcript", async () => {
    mockGrantedScopes.all = false;
    const nonces = mintNonces();
    openStage(mayAsk);
    await waitFor(() => expect(fact("Pod")).toHaveTextContent(AGENT_RUN));
    await wait(2);
    expect(nonces).toEqual([]);
    expect(screen.queryByRole("tab", { name: "Transcript" })).toBeNull();
  });

  it("is reported lost when it cannot be opened again, with Reconnect", async () => {
    mintNonces();
    openStage(inApproveMode, listening, "?tab=transcript");
    const socket = await attached();
    await receive(socket, ...recordedRunUpdates.slice(0, 2));
    expect(screen.getByText("The agent is working")).toBeInTheDocument();

    FakeWebSocket.onDial = (next) => next.drop(4404);
    act(() => socket.drop());
    // Five more tries, after 2, 4, 8, 16 and 32 seconds.
    await wait(30);
    expect(alert("Live session lost")).toBeNull();
    await wait(40);
    expect(alert("Live session lost")).toBeVisible();
    expect(FakeWebSocket.sockets).toHaveLength(6);
    expect(screen.queryByText("The agent is working")).toBeNull();
    expect(screen.getByText("Plan (latest status)")).toBeInTheDocument();

    FakeWebSocket.onDial = (next) => next.open();
    await user.click(screen.getByRole("button", { name: "Reconnect" }));
    await attached(6);
    await waitFor(() => expect(alert("Live session lost")).toBeNull());
  });

  it("says when the Hub refuses it, with no Reconnect", async () => {
    const nonces = mintNonces(403);
    openStage(inApproveMode);
    await waitFor(() =>
      expect(alert("Your role cannot open the live session")).toBeVisible()
    );
    expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
    await wait(60);
    expect(nonces).toHaveLength(1);
  });
});

describe("the agent's questions", () => {
  const answerBox = () => screen.getByRole("textbox", { name: "Answer" });

  it("are answered, or declined, one after the other", async () => {
    mintNonces();
    const toasts = openStage(mayAsk);
    const socket = await attached();
    await receive(
      socket,
      agentQuestion("kask-1", "Which branch?"),
      agentQuestion("kask-2", "Which profile?")
    );
    expect(screen.getByText("Which branch?")).toBeVisible();
    await user.type(answerBox(), "main");
    await user.click(screen.getByRole("button", { name: "Answer" }));

    // The next question starts with an empty answer.
    expect(await screen.findByText("Which profile?")).toBeVisible();
    expect(answerBox()).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Decline" }));
    expect(questionAlert()).toBeNull();
    expect(socket.answers).toEqual([
      {
        jsonrpc: "2.0",
        id: "kask-1",
        result: { action: "accept", content: { answer: "main" } },
      },
      { jsonrpc: "2.0", id: "kask-2", result: { action: "decline" } },
    ]);
    expect(toasts()).toEqual(["Answer sent", "Question declined"]);
    await expectStatusLineFocused();
  });

  it("keep the typed answer through a dropped connection", async () => {
    mintNonces();
    const toasts = openStage(mayAsk);
    const first = await attached();
    await receive(first, agentQuestion("kask-1", "Which branch?"));
    await user.type(answerBox(), "main");

    FakeWebSocket.openAsks = [agentQuestion("kask-1", "Which branch?")];
    act(() => first.drop());
    await wait(2);
    const second = await attached(1);
    await waitFor(() => expect(answerBox()).toHaveValue("main"));
    expect(toasts()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Answer" }));
    expect(first.answers).toEqual([]);
    expect(second.answers).toHaveLength(1);
  });

  it.each([
    [
      { action: "cancel" },
      "Nobody answered the agent's question, so the run fails",
    ],
    [
      { action: "accept", content: { answer: "main" } },
      "Question closed in another session",
    ],
  ])(
    "say how they closed without this page's answer: %j",
    async (result, toast) => {
      mintNonces();
      const toasts = openStage(mayAsk);
      const socket = await attached();
      await receive(socket, agentQuestion("kask-1", "Which branch?"));
      expect(questionAlert()).toBeVisible();
      await receive(socket, questionClosed("kask-1", result));
      expect(questionAlert()).toBeNull();
      expect(toasts()).toEqual([toast]);
      expect(socket.answers).toEqual([]);
    }
  );

  it("say that they closed when the run ended while the connection was down", async () => {
    mintNonces();
    const toasts = openStage(mayAsk);
    const socket = await attached();
    await receive(socket, agentQuestion("kask-1", "Which branch?"));
    serveAgentRuns([agentRunOf("1", { phase: "Failed" })]);
    act(() => socket.drop());
    await waitFor(() =>
      expect(toasts()).toEqual(["Question closed before you answered"])
    );
    expect(questionAlert()).toBeNull();
  });
});

describe("the live transcript", () => {
  const panel = () => screen.getByRole("tabpanel", { name: "Transcript" });

  it("shows what the agent does, and stays when the run ends", async () => {
    mintNonces();
    openStage(runWith({}), listening, "?tab=transcript");
    const socket = await attached();
    expect(
      within(panel()).getByText("No transcript entries yet.")
    ).toBeVisible();
    await receive(socket, ...recordedRunUpdates);
    const last = "Done: the echo steps ran.";
    expect(await within(panel()).findByText(last)).toBeVisible();
    expect(
      within(panel()).getByRole("button", { name: /echo step-1/ })
    ).toBeVisible();

    // The agent run ends, and the Hub closes the session as its pod goes.
    serveRun(runWith({ status: "Succeeded" }));
    serveAgentRuns([agentRunOf("1", { phase: "Succeeded" })]);
    act(() => socket.drop(1001));
    await wait(10);
    expect(
      within(panel()).getByText(
        "The run ended. This transcript is not kept after you leave the page."
      )
    ).toBeVisible();
    expect(within(panel()).getByText(last)).toBeVisible();
    expect(within(panel()).queryByText(/^Interrupted/)).toBeNull();
    expect(alert("Live session lost")).toBeNull();
    expect(FakeWebSocket.sockets).toHaveLength(1);
  });

  it("shows the agent's question where it asked it, also after it closed", async () => {
    mintNonces();
    openStage(runWith({}), listening, "?tab=transcript");
    const socket = await attached();
    await receive(socket, ...recordedAskFrames);
    const transcript = await within(panel()).findByRole("region", {
      name: "Transcript",
    });
    expect(within(transcript).getByText("Question")).toBeVisible();
    expect(within(transcript).getByText(RECORDED_QUESTION)).toBeVisible();
  });

  it("brings the agent run's usage, which the page keeps when the run ends", async () => {
    mintNonces();
    const known = { maxTurns: 8, model: "gpt-4o" };
    openStage(runWith({}), { ...listening, usage: known });
    const socket = await attached();
    const shown = () =>
      ["Turns", "Tokens", "Cost"].map((term) => fact(term).textContent);
    await waitFor(() =>
      expect(shown()).toEqual(Array(3).fill("Not reported yet"))
    );
    await receive(socket, ...recordedRunUpdates);
    await waitFor(() =>
      expect(shown()).toEqual(["4 of 8", "50 input, 25 output", "$0.00"])
    );

    // The Hub's own record of the run that ended has no tokens.
    serveRun(runWith({ status: "Succeeded" }));
    serveAgentRuns([
      agentRunOf("1", {
        phase: "Succeeded",
        usage: { ...known, turnsUsed: 5, cost: 0.01 },
      }),
    ]);
    await wait(10);
    expect(shown()).toEqual(["5 of 8", "50 input, 25 output", "$0.01"]);
  });

  it("is not offered for a stage that had ended when the page opened", async () => {
    const nonces = mintNonces();
    openStage(
      runWith({ status: "Succeeded" }),
      { phase: "Succeeded" },
      "?tab=transcript"
    );
    await waitFor(() => expect(fact("Pod")).toHaveTextContent(AGENT_RUN));
    expect(screen.queryByRole("tab", { name: "Transcript" })).toBeNull();
    expect(nonces).toEqual([]);
  });
});
