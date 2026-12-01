import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  FakeWebSocket,
  approved,
  cancelled,
  installFakeWebSocket,
  mintNonces,
  permissionRequest,
  resolution,
  toolCallUpdate,
} from "@app/queries/agentic/__fixtures__/acp-socket";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  act,
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";

import {
  agentRunOf,
  fact,
  probe,
  renderStage,
  resetTranscript,
  restoreScrollIntoView,
  run,
  stage,
  useAgentRuns,
  useRun,
} from "./__fixtures__/stage-page";
import StageRunDetail from "./stage-run-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@monaco-editor/react", () =>
  jest.requireActual("@app/test-config/fake-monaco-editor")
);
// react-markdown is ESM only; the transcript passes it messages verbatim.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="markdown">{children}</div>
  ),
}));
jest.mock("@patternfly/react-log-viewer", () =>
  jest.requireActual("@app/test-config/fake-log-viewer")
);

const mockGrantedScopes = { all: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.all,
}));

installFakeWebSocket();
afterEach(restoreScrollIntoView);
afterEach(() => jest.useRealTimers());

beforeEach(() => {
  // A real Hub: approvals are the agent's live permission requests.
  withCapabilities({ stageApproval: false });
  mockGrantedScopes.all = true;
  resetTranscript();
});

/** A run whose first stage, in approve mode, runs. */
const inApproveMode = run(
  [
    stage(1, "Prepare proposal", "Running", {
      requiresApproval: true,
      startedAt: "2026-11-10T10:06:00Z",
    }),
    stage(2, "Migrate", "Pending"),
  ],
  "Running"
);

/** The stage page's socket (the `index`th it dialed) once it is attached. */
const attached = async (index = 0) => {
  await waitFor(() =>
    expect(FakeWebSocket.sockets[index]?.sent[0]?.method).toBe("initialize")
  );
  return FakeWebSocket.sockets[index];
};

const alertTitle = "Prepare proposal needs approval";

/** The header's run status line, where focus goes once an alert goes. */
const statusLine = () =>
  screen
    .getByRole("heading", { level: 1 })
    .closest(".pf-v6-c-page__main-section")
    ?.querySelector("[tabindex='-1']");

/** The stage page of stage 1, and the toasts it pushes. */
const renderStageWithToasts = (search = "") => {
  const notifications = createMockNotifications();
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter initialEntries={[`/plan-runs/1/stages/1${search}`]}>
        <Routes>
          <Route path={DevPaths.stageRunDetails} element={<StageRunDetail />} />
        </Routes>
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return notifications;
};

describe("StageRunDetail, live approvals", () => {
  it("shows the agent's request and approves it in the live session", async () => {
    const user = userEvent.setup();
    const nonces = mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    const notifications = renderStageWithToasts();

    const socket = await attached();
    expect(nonces).toEqual(["run-1-stage-1"]);
    expect(screen.queryByText(alertTitle)).toBeNull();

    act(() =>
      socket.receive(permissionRequest("kperm-1", "shell · mvn verify"))
    );
    expect(await screen.findByText(alertTitle)).toBeVisible();
    expect(
      screen.getByText(
        "Prepare proposal Agent asks for approval to continue with: shell · mvn verify. A request nobody answers in time is denied."
      )
    ).toBeVisible();

    await user.click(
      screen.getByRole("button", { name: "Approve and continue" })
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Approve and continue",
      })
    );

    expect(socket.answers).toEqual([
      {
        jsonrpc: "2.0",
        id: "kperm-1",
        result: { outcome: { outcome: "selected", optionId: "allow_once" } },
      },
    ]);
    await waitFor(() => expect(screen.queryByText(alertTitle)).toBeNull());
    // Sent; approved once the agent says the action runs.
    expect(notifications.pushNotification).not.toHaveBeenCalled();
    act(() => socket.receive(toolCallUpdate("kperm-1", "in_progress")));
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Request approved",
        variant: "success",
      })
    );
  });

  it("opens Logs with the request's alert too", async () => {
    mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    renderStage("1", "?tab=logs");
    const socket = await attached();
    act(() => socket.receive(permissionRequest("kperm-1")));
    const panel = await screen.findByRole("tabpanel", { name: "Logs" });
    expect(await within(panel).findByText(alertTitle)).toBeVisible();
    expect(
      within(panel).getByRole("button", { name: "Approve and continue" })
    ).toBeVisible();
  });

  it("takes the alert down when the request is answered elsewhere", async () => {
    mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    const notifications = renderStageWithToasts();
    const socket = await attached();
    act(() => socket.receive(permissionRequest("kperm-1")));
    expect(await screen.findByText(alertTitle)).toBeVisible();

    act(() => socket.receive(resolution("kperm-1", approved)));
    await waitFor(() => expect(screen.queryByText(alertTitle)).toBeNull());
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Request answered",
      message: "Someone answered it in another session.",
      variant: "info",
    });
    expect(socket.answers).toEqual([]);
  });

  it("moves focus to the status line when the request closes while its confirm is open", async () => {
    const user = userEvent.setup();
    mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    renderStageWithToasts();
    const socket = await attached();
    act(() => socket.receive(permissionRequest("kperm-1")));
    await user.click(
      await screen.findByRole("button", { name: "Approve and continue" })
    );
    expect(screen.getByRole("dialog")).toBeVisible();

    act(() => socket.receive(resolution("kperm-1", approved)));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(statusLine()).toHaveFocus());
    expect(socket.answers).toEqual([]);
  });

  it("closes the confirm when its request closes and the next one shows, sending nothing", async () => {
    const user = userEvent.setup();
    mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    renderStageWithToasts();
    const socket = await attached();
    act(() => {
      socket.receive(permissionRequest("kperm-1", "shell · mvn verify"));
      socket.receive(permissionRequest("kperm-2", "shell · rm -rf"));
    });
    expect(
      await screen.findByText(/continue with: shell · mvn verify\./)
    ).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Approve and continue" })
    );
    expect(screen.getByRole("dialog")).toBeVisible();

    // Answered elsewhere: the queued request shows, the confirm goes.
    act(() => socket.receive(resolution("kperm-1", approved)));
    expect(
      await screen.findByText(/continue with: shell · rm -rf\./)
    ).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(socket.answers).toEqual([]);
  });

  it("moves focus to the status line when the request closes while Approve has focus", async () => {
    mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    renderStageWithToasts();
    const socket = await attached();
    act(() => socket.receive(permissionRequest("kperm-1")));
    const approve = await screen.findByRole("button", {
      name: "Approve and continue",
    });
    act(() => approve.focus());
    expect(approve).toHaveFocus();

    act(() => socket.receive(resolution("kperm-1", approved)));
    await waitFor(() => expect(screen.queryByText(alertTitle)).toBeNull());
    await waitFor(() => expect(statusLine()).toHaveFocus());
    expect(socket.answers).toEqual([]);
  });

  it("keeps a warning after a request closed unanswered, until Reconnect attaches again", async () => {
    const user = userEvent.setup();
    const nonces = mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    const notifications = renderStageWithToasts();
    const first = await attached();
    act(() => first.receive(permissionRequest("kperm-1")));
    expect(await screen.findByText(alertTitle)).toBeVisible();

    // Nobody answered in time, or the run ended.
    act(() => first.receive(resolution("kperm-1", cancelled)));
    expect(
      await screen.findByRole("heading", {
        name: "Warning alert: Agent requests denied",
      })
    ).toBeVisible();
    expect(
      screen.getByText(
        "A request closed without an answer. The agent's requests are denied until this page reconnects."
      )
    ).toBeVisible();
    expect(screen.queryByText(alertTitle)).toBeNull();
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Request denied",
      message: "The request closed without an answer.",
      variant: "warning",
    });

    await user.click(screen.getByRole("button", { name: "Reconnect" }));
    expect(first.closedWith).toBe(1000);
    await attached(1);
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: /Agent requests denied/ })
      ).toBeNull()
    );
    expect(nonces).toEqual(["run-1-stage-1", "run-1-stage-1"]);
    expect(first.answers).toEqual([]);
    // The warning went from under focus: focus moves to the status line.
    await waitFor(() => expect(statusLine()).toHaveFocus());
  });

  it("says the live session is lost on the view tabs too, and Reconnect attaches again", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    // Every dial drops (4404: the sandbox is not there) until the re-dials
    // are spent.
    FakeWebSocket.onDial = (socket) => socket.drop(4404);
    const nonces = mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    renderStage("1", "?tab=logs");
    const panel = await screen.findByRole("tabpanel", { name: "Logs" });
    for (let dial = 1; dial <= 6; dial++) {
      await waitFor(() => expect(FakeWebSocket.sockets).toHaveLength(dial));
      // The drop lands, then the next dial waits 2 s, then twice as long.
      await act(() => new Promise((r) => setTimeout(r, 50)));
      if (dial < 6)
        act(() => jest.advanceTimersByTime(2_000 * 2 ** (dial - 1)));
    }
    expect(
      await within(panel).findByRole("heading", {
        name: "Warning alert: Live session lost",
      })
    ).toBeVisible();
    expect(
      within(panel).getByText(
        "This page lost the agent's live session. The agent's requests are denied until this page reconnects."
      )
    ).toBeVisible();

    FakeWebSocket.onDial = (socket) => socket.open();
    await user.click(within(panel).getByRole("button", { name: "Reconnect" }));
    await attached(6);
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: /Live session lost/ })
      ).toBeNull()
    );
    expect(nonces).toHaveLength(7);
  });

  it("says on Details when the Hub refuses the live session, with no Reconnect", async () => {
    // The Hub refuses the page a nonce: the page stops dialing.
    const nonces = mintNonces(403);
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    renderStage("1");
    expect(
      await screen.findByRole("heading", {
        name: "Warning alert: Your role cannot open the live session",
      })
    ).toBeVisible();
    expect(
      screen.getByText(
        "Approving the agent's requests needs the agentic.agentruns.acp scope. While no one who has it is on this page, the agent's requests are denied."
      )
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
    expect(nonces).toHaveLength(1);
    expect(FakeWebSocket.sockets).toEqual([]);
  });

  it("says the agent asks before each action, while the stage runs", async () => {
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1")]);
    renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Approval")).toHaveTextContent(
      "Before each action, while the stage runs"
    );
  });

  describe("a run on several applications", () => {
    const customer = { id: 1, name: "Customer Management" };
    const inventory = { id: 2, name: "Inventory Service" };
    const onSeveral = { ...inApproveMode, applications: [customer, inventory] };
    const customerRun = agentRunOf("1", {
      application: customer,
      acpReady: true,
    });
    const inventoryRun = agentRunOf("1", {
      name: "run-1-stage-1-app-2",
      application: inventory,
      podName: "pod-inventory",
      acpReady: true,
    });
    /** The socket of agent run `name`, once it is attached. */
    const socketOf = async (name: string) => {
      await waitFor(() =>
        expect(
          FakeWebSocket.sockets.find(
            (socket) =>
              socket.url.includes(`/agentruns/${name}/acp`) &&
              socket.sent[0]?.method === "initialize"
          )
        ).toBeDefined()
      );
      return FakeWebSocket.sockets.find((socket) =>
        socket.url.includes(`/agentruns/${name}/acp`)
      ) as FakeWebSocket;
    };
    const approveInDialog = async (
      user: ReturnType<typeof userEvent.setup>
    ) => {
      await user.click(
        screen.getByRole("button", { name: "Approve and continue" })
      );
      const dialog = screen.getByRole("dialog");
      await user.click(
        within(dialog).getByRole("button", { name: "Approve and continue" })
      );
    };

    it("approves the request of the shown application", async () => {
      const user = userEvent.setup();
      mintNonces();
      useRun(onSeveral);
      useAgentRuns([customerRun, inventoryRun]);
      renderStageWithToasts("?application=2");
      const socket = await socketOf("run-1-stage-1-app-2");

      act(() => socket.receive(permissionRequest("kperm-1")));
      expect(
        await screen.findByRole("heading", {
          name: "Warning alert: Prepare proposal needs approval for Inventory Service",
        })
      ).toBeVisible();
      await user.click(
        screen.getByRole("button", { name: "Approve and continue" })
      );
      const dialog = screen.getByRole("dialog");
      expect(dialog).toHaveTextContent(
        "This answers the request for Inventory Service only."
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Approve and continue" })
      );
      expect(socket.answers).toEqual([
        {
          jsonrpc: "2.0",
          id: "kperm-1",
          result: { outcome: { outcome: "selected", optionId: "allow_once" } },
        },
      ]);
    });

    it("attaches to every application's agent run and approves another application's request in its own session", async () => {
      const user = userEvent.setup();
      const nonces = mintNonces();
      useRun(onSeveral);
      useAgentRuns([customerRun, inventoryRun]);
      renderStageWithToasts("?application=2");
      const customerSocket = await socketOf("run-1-stage-1");
      const inventorySocket = await socketOf("run-1-stage-1-app-2");
      expect([...nonces].sort()).toEqual([
        "run-1-stage-1",
        "run-1-stage-1-app-2",
      ]);

      // The page shows Inventory Service; Customer Management's agent asks.
      act(() =>
        customerSocket.receive(
          permissionRequest("kperm-1", "shell · mvn verify")
        )
      );
      expect(
        await screen.findByRole("heading", {
          name: "Warning alert: Prepare proposal needs approval for Customer Management",
        })
      ).toBeVisible();
      await user.click(
        screen.getByRole("button", { name: "Approve and continue" })
      );
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "This answers the request for Customer Management only."
      );
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Approve and continue",
        })
      );
      expect(customerSocket.answers).toEqual([
        {
          jsonrpc: "2.0",
          id: "kperm-1",
          result: { outcome: { outcome: "selected", optionId: "allow_once" } },
        },
      ]);
      expect(inventorySocket.answers).toEqual([]);
      // The selection stays where the user put it.
      expect(
        screen.getByRole("heading", { level: 1 }).closest("section")
      ).toHaveTextContent("Inventory Service");

      // Then the other application's request, with the same id.
      act(() => inventorySocket.receive(permissionRequest("kperm-1")));
      expect(
        await screen.findByRole("heading", {
          name: "Warning alert: Prepare proposal needs approval for Inventory Service",
        })
      ).toBeVisible();
      await approveInDialog(user);
      expect(inventorySocket.answers).toHaveLength(1);
      expect(customerSocket.answers).toHaveLength(1);
    });

    it("says how many requests wait and whose, and approves the one moved to in its own session", async () => {
      const user = userEvent.setup();
      mintNonces();
      useRun(onSeveral);
      useAgentRuns([customerRun, inventoryRun]);
      renderStageWithToasts("?application=2");
      const customerSocket = await socketOf("run-1-stage-1");
      const inventorySocket = await socketOf("run-1-stage-1-app-2");

      act(() => {
        customerSocket.receive(
          permissionRequest("kperm-1", "shell · mvn verify")
        );
        inventorySocket.receive(permissionRequest("kperm-1", "shell · ls"));
      });
      expect(
        await screen.findByText(/continue with: shell · mvn verify\./)
      ).toBeVisible();
      expect(
        screen.getByText(
          "1 more request waits for approval, from Inventory Service."
        )
      ).toBeVisible();

      // The waiting request, before it can time out unseen.
      await user.click(
        screen.getByRole("button", { name: "Show next request" })
      );
      expect(
        await screen.findByRole("heading", {
          name: "Warning alert: Prepare proposal needs approval for Inventory Service",
        })
      ).toBeVisible();
      expect(screen.getByText(/continue with: shell · ls\./)).toBeVisible();
      expect(
        screen.getByText(
          "1 more request waits for approval, from Customer Management."
        )
      ).toBeVisible();
      await approveInDialog(user);
      expect(inventorySocket.answers).toHaveLength(1);
      expect(customerSocket.answers).toEqual([]);

      // The one left shows, with nothing behind it.
      expect(
        await screen.findByText(/continue with: shell · mvn verify\./)
      ).toBeVisible();
      expect(screen.queryByText(/wait(s)? for approval/)).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Show next request" })
      ).toBeNull();
    });

    it("selects the requesting application in one step, and never by itself", async () => {
      const user = userEvent.setup();
      mintNonces();
      useRun(onSeveral);
      useAgentRuns([customerRun, inventoryRun]);
      renderStageWithToasts("?application=2");
      const customerSocket = await socketOf("run-1-stage-1");
      const inventorySocket = await socketOf("run-1-stage-1-app-2");

      act(() =>
        customerSocket.receive(
          permissionRequest("kperm-1", "shell · mvn verify")
        )
      );
      expect(
        await screen.findByRole("heading", {
          name: "Warning alert: Prepare proposal needs approval for Customer Management",
        })
      ).toBeVisible();
      // The page stays on Inventory Service: its log is not the request's.
      expect(
        screen.getByRole("button", { name: "Application: Inventory Service" })
      ).toBeVisible();
      expect(screen.queryByRole("link", { name: "View logs" })).toBeNull();

      await user.click(
        screen.getByRole("button", { name: "Show Customer Management" })
      );
      const toggle = await screen.findByRole("button", {
        name: "Application: Customer Management",
      });
      await waitFor(() => expect(toggle).toHaveFocus());
      // The same request, now with the shown application's log.
      expect(
        screen.getByRole("heading", {
          name: "Warning alert: Prepare proposal needs approval for Customer Management",
        })
      ).toBeVisible();
      expect(
        screen.queryByRole("button", { name: "Show Customer Management" })
      ).toBeNull();
      expect(screen.getByRole("link", { name: "View logs" })).toBeVisible();

      await approveInDialog(user);
      expect(customerSocket.answers).toEqual([
        {
          jsonrpc: "2.0",
          id: "kperm-1",
          result: { outcome: { outcome: "selected", optionId: "allow_once" } },
        },
      ]);
      expect(inventorySocket.answers).toEqual([]);
    });

    it("offers the requesting application on the view tabs too", async () => {
      const user = userEvent.setup();
      mintNonces();
      useRun(onSeveral);
      useAgentRuns([customerRun, inventoryRun]);
      renderStageWithToasts("?application=1&tab=logs");
      const inventorySocket = await socketOf("run-1-stage-1-app-2");
      act(() => inventorySocket.receive(permissionRequest("kperm-1")));
      await user.click(
        await screen.findByRole("button", { name: "Show Inventory Service" })
      );
      expect(
        await screen.findByRole("button", {
          name: "Application: Inventory Service",
        })
      ).toBeVisible();
      expect(
        screen.getByRole("tab", { name: "Logs", selected: true })
      ).toBeVisible();
    });

    it("closes the confirm when its request closes and another application's request with the same id shows, sending nothing", async () => {
      const user = userEvent.setup();
      mintNonces();
      useRun(onSeveral);
      useAgentRuns([customerRun, inventoryRun]);
      renderStageWithToasts("?application=1");
      const customerSocket = await socketOf("run-1-stage-1");
      const inventorySocket = await socketOf("run-1-stage-1-app-2");
      act(() => {
        customerSocket.receive(
          permissionRequest("kperm-1", "shell · mvn verify")
        );
        inventorySocket.receive(permissionRequest("kperm-1", "shell · rm -rf"));
      });
      expect(
        await screen.findByText(/continue with: shell · mvn verify\./)
      ).toBeVisible();
      await user.click(
        screen.getByRole("button", { name: "Approve and continue" })
      );
      expect(screen.getByRole("dialog")).toBeVisible();

      // Answered elsewhere: Inventory Service's kperm-1 shows, the confirm goes.
      act(() => customerSocket.receive(resolution("kperm-1", approved)));
      expect(
        await screen.findByText(/continue with: shell · rm -rf\./)
      ).toBeVisible();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(customerSocket.answers).toEqual([]);
      expect(inventorySocket.answers).toEqual([]);
    });

    it("names the application whose session has a problem", async () => {
      mintNonces();
      useRun(onSeveral);
      useAgentRuns([customerRun, inventoryRun]);
      renderStageWithToasts("?application=1");
      await socketOf("run-1-stage-1");
      const inventorySocket = await socketOf("run-1-stage-1-app-2");
      act(() => inventorySocket.receive(permissionRequest("kperm-1")));
      act(() => inventorySocket.receive(resolution("kperm-1", cancelled)));
      expect(
        await screen.findByRole("heading", {
          name: "Warning alert: Agent requests denied for Inventory Service",
        })
      ).toBeVisible();
    });
  });

  it("says when the agent asked a question the page cannot answer", async () => {
    mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    renderStageWithToasts();
    const socket = await attached();
    act(() =>
      socket.receive({
        jsonrpc: "2.0",
        id: "kask-1",
        method: "elicitation/create",
        params: {
          sessionId: "20261130_1",
          message: "Which branch?",
          requestedSchema: { type: "object", properties: {} },
        },
      })
    );
    expect(
      await screen.findByRole("heading", {
        name: "Warning alert: The agent asked a question",
      })
    ).toBeVisible();
    expect(
      screen.getByText(
        "This page cannot answer questions. If nobody answers it in time, the run fails."
      )
    ).toBeVisible();

    act(() =>
      socket.receive({
        jsonrpc: "2.0",
        id: "kask-1",
        result: { action: "cancel" },
      })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: /asked a question/ })
      ).toBeNull()
    );
    expect(socket.answers).toEqual([]);
  });

  it("points to another stage that asks for approval now", async () => {
    const user = userEvent.setup();
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "Succeeded", {
            requiresApproval: true,
            startedAt: "2026-11-10T10:06:00Z",
          }),
          stage(2, "Migrate", "Running", {
            requiresApproval: true,
            startedAt: "2026-11-10T10:16:00Z",
          }),
        ],
        "Running"
      )
    );
    useAgentRuns([agentRunOf("1", { phase: "Succeeded" })]);
    renderStage("1");
    const alert = await screen.findByRole("heading", {
      name: "Info alert: Migrate asks for approval before each action",
    });
    expect(
      screen.getByText(
        "Its requests show on its stage page. While nobody has that page open, they are denied."
      )
    ).toBeVisible();
    // The approval fact reads the mode: nothing records live answers.
    expect(fact("Approval")).toHaveTextContent(
      "Before each action, while the stage runs"
    );
    const pointer = alert.closest(".pf-v6-c-alert") as HTMLElement;
    // It comes and goes as the stages run: announced, as the other notices are.
    expect(pointer).toHaveAttribute("aria-live", "polite");
    await user.click(within(pointer).getByRole("link", { name: "View stage" }));
    expect(probe.location?.pathname).toBe("/plan-runs/1/stages/2");
  });

  it("does not attach before the agent run listens", async () => {
    const nonces = mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: false })]);
    renderStage("1");
    // The agent run is read: the page knows whether it listens.
    expect(await screen.findByText("run-1-stage-1-x7k2p")).toBeVisible();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(nonces).toEqual([]);
    expect(FakeWebSocket.sockets).toEqual([]);
  });

  it("does not attach for a user without the live session scope", async () => {
    mockGrantedScopes.all = false;
    const nonces = mintNonces();
    useRun(inApproveMode);
    useAgentRuns([agentRunOf("1", { acpReady: true })]);
    renderStage("1");
    // The agent run is read: the page knows whether it listens.
    expect(await screen.findByText("run-1-stage-1-x7k2p")).toBeVisible();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(nonces).toEqual([]);
    expect(FakeWebSocket.sockets).toEqual([]);
  });
});
