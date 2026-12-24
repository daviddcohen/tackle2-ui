import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";
import {
  agenticError,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
import { fakeLogViewer } from "@app/test-config/fake-log-viewer";
import { act, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  RUN_NAME,
  agentRunOf,
  alertHeadings,
  awaiting,
  fact,
  factTerms,
  heldAt,
  probe,
  renderStage,
  resetTranscript,
  resourceOf,
  restoreScrollIntoView,
  run,
  running,
  setTranscript,
  stage,
  useAgentRuns,
  useRun,
} from "./__fixtures__/stage-page";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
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

afterEach(restoreScrollIntoView);

beforeEach(() => {
  mockGrantedScopes.all = true;
  resetTranscript();
  useAgentRuns([]);
});

describe("StageRunDetail", () => {
  /** The trail's links, as name and href. */
  const trailLinks = () =>
    within(screen.getByRole("navigation", { name: "Breadcrumb" }))
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);

  it("is titled by the stage, under the trail of its run", async () => {
    useRun(awaiting);
    renderStage("1");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Prepare proposal" })
    ).toBeInTheDocument();
    expect(trailLinks()).toEqual([
      ["Plan runs", "/plan-runs"],
      [RUN_NAME, `/plan-runs/${RUN_NAME}`],
    ]);
    expect(
      screen.getByRole("link", { name: "Customer Management" })
    ).toHaveAttribute("href", "/applications/1");
    expect(screen.getByText("Stage 1 of 2")).toBeInTheDocument();
    expect(screen.getByText(/^Started 2026-11-10 10:06/)).toBeInTheDocument();
  });

  it("says Stage not found, and offers the way back to the run", async () => {
    useRun(awaiting);
    renderStage("9");
    expect(
      await screen.findByRole("heading", { name: "Stage not found" })
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: `Back to ${RUN_NAME}` })
    );
    expect(probe.location?.pathname).toBe(`/plan-runs/${RUN_NAME}`);
  });

  const failed = run(
    [
      stage(1, "Prepare proposal", "Failed", {
        startedAt: "2026-11-10T10:06:00Z",
        output: "Error: Unable to resolve dependency tree.",
      }),
      stage(2, "Migrate", "Pending"),
    ],
    "Failed"
  );

  it("keeps the alert of a stage awaiting approval on every tab", async () => {
    const user = userEvent.setup();
    useRun(awaiting);
    useAgentRuns([agentRunOf("1", { phase: "AwaitingApproval" })]);
    renderStage("1");
    for (const name of ["Details", "Transcript", "Logs", "YAML"]) {
      await user.click(await screen.findByRole("tab", { name }));
      expect(screen.getByText(/Prepare proposal needs approval/)).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Approve and continue" })
      ).toBeVisible();
    }
  });

  it("lands on the log after View logs, with focus", async () => {
    Element.prototype.scrollIntoView = jest.fn();
    useRun(awaiting);
    useAgentRuns([agentRunOf("1", { phase: "AwaitingApproval" })]);
    renderStage("1");
    // Before its agent run is read, View logs focuses the tab panel instead.
    await waitFor(() => expect(fact("Pod")).toHaveTextContent(RUN_NAME));
    await userEvent.click(screen.getByRole("link", { name: "View logs" }));
    expect(probe.search).toBe("?tab=logs");
    const log = await screen.findByRole("region", { name: "Agent log" });
    await waitFor(() =>
      expect(log.scrollIntoView).toHaveBeenCalledWith({ block: "start" })
    );
    expect(log).toHaveFocus();
  });

  it("shows why a failed stage failed, with Run again, above its logs", async () => {
    useRun(failed);
    useAgentRuns([agentRunOf("1", { phase: "Failed" })]);
    renderStage("1", "?tab=logs");
    expect(
      await screen.findByText("Error: Unable to resolve dependency tree.")
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Run again" })).toBeVisible();
  });

  it("keeps Run again open when the run is deleted elsewhere, until it closes", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("/hub/applications", () => HttpResponse.json([])),
      http.get("/hub/identities", () => HttpResponse.json([]))
    );
    useRun(failed);
    useAgentRuns([agentRunOf("1", { phase: "Failed" })]);
    stubAgentic(server, { plans: [], applicationMigrations: {} });
    renderStage("1");
    const runAgain = await screen.findByRole("button", { name: "Run again" });
    await waitFor(() =>
      expect(runAgain).not.toHaveAttribute("aria-disabled", "true")
    );
    await user.click(runAgain);
    const dialog = await screen.findByRole("dialog");

    stubAgentic(server, { planRuns: [], stageAgentRuns: [] });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    // The page behind the dialog says so: the 404 was read.
    expect(
      await screen.findByText(/could not be refreshed/)
    ).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(
      await screen.findByRole("heading", { name: "Plan run not found" })
    ).toBeInTheDocument();
  });

  it("explains a pending stage in its status line; its tabs say they fill once the stage starts", async () => {
    const user = userEvent.setup();
    useRun(awaiting);
    renderStage("2");
    const reason = "Starts after Prepare proposal is approved";
    expect(await screen.findByText(reason)).toBeVisible();
    expect(alertHeadings()).toHaveLength(0);
    // Its skills are known from the run's snapshot before it starts.
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Details",
      "Skills",
      "Transcript",
      "Logs",
      "YAML",
    ]);
    await user.click(screen.getByRole("tab", { name: "Logs" }));
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "The logs appear when this stage starts",
      })
    ).toBeVisible();
  });

  it("says that a stage whose agent run waits for its pod is starting, with the controller's reason", async () => {
    const reason =
      'Waiting for sandbox pod "run-1-stage-1" to run (unschedulable: 0/1 nodes are available: 1 node(s) were unschedulable.)';
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "Pending"),
          stage(2, "Migrate", "Pending"),
        ],
        "Running"
      )
    );
    useAgentRuns([
      agentRunOf("1", {
        phase: "Pending",
        podName: "run-1-stage-1",
        usage: undefined,
        waitingReason: reason,
      }),
    ]);
    renderStage("1");
    expect(await screen.findByText("Starting")).toBeVisible();
    expect(
      await screen.findByText(`The agent is starting: ${reason}`)
    ).toBeVisible();
    expect(fact("Pod")).toHaveTextContent("run-1-stage-1");
    expect(fact("Turns")).toHaveTextContent("Not reported yet");
  });

  it("says a held run's stage is on hold, with the run's reason", async () => {
    const reason = 'AgentWorkflow "java-ee-to-quarkus" is not Ready';
    useRun(heldAt(running, reason));
    useAgentRuns([agentRunOf("1")]);
    renderStage("1");
    // In the status line and in the Agent run section's description.
    await waitFor(() =>
      expect(screen.getAllByText(`On hold: ${reason}`)).toHaveLength(2)
    );
  });

  it("opens Details by default, and keeps the open tab in the URL", async () => {
    useRun(running);
    useAgentRuns([agentRunOf("1")]);
    renderStage("1");
    const details = await screen.findByRole("tab", { name: "Details" });
    expect(details).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("heading", { level: 2, name: "Instructions" })
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "YAML" }));
    expect(probe.search).toBe("?tab=yaml");
    expect(screen.getByRole("tab", { name: "YAML" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  });

  it("shows the messages of a stage that was not recorded on its Transcript tab", async () => {
    setTranscript({
      status: "skipped",
      skipReason: "approveMode",
    });
    useRun(awaiting);
    useAgentRuns([
      agentRunOf("1", {
        phase: "AwaitingApproval",
        liveMessages: [
          {
            role: "agent",
            content: "Analysis complete.",
            timestamp: "2026-11-10T10:15:00Z",
          },
          {
            role: "user",
            content: "Looks good.",
            timestamp: "2026-11-10T10:16:00Z",
          },
        ],
      }),
    ]);
    renderStage("1", "?tab=transcript");
    expect(await screen.findByText("Analysis complete.")).toBeVisible();
    expect(screen.getByText("Looks good.")).toBeVisible();
  });

  it("says Unavailable for a finished stage whose agent run the Hub no longer has", async () => {
    // A failed stage with a reason names its agent run.
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "Failed", {
            startedAt: "2026-11-10T10:06:00Z",
            output: "Error: Unable to resolve dependency tree.",
          }),
        ],
        "Failed"
      )
    );
    server.use(
      http.get(`${HUB_AGENTIC_PATHS.agentRuns}/:name`, () =>
        HttpResponse.json({}, { status: 404 })
      )
    );
    renderStage("1", "?tab=transcript");
    expect(
      await within(await screen.findByRole("tabpanel")).findByText(
        "Unavailable"
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText("The agent did not start for this stage")
    ).toBeNull();
  });

  it("shows a running and a failed Try again, then focuses the tab", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation();
    useRun(running);
    useAgentRuns("error");
    renderStage("1", "?tab=logs");
    const panel = await screen.findByRole("tabpanel", { name: "Logs" });
    const retry = await within(panel).findByRole("button", {
      name: "Try again",
    });
    act(() => retry.focus());
    const release = stubAgenticPending(server, "stageAgentRuns");
    await userEvent.keyboard("{Enter}");
    expect(await within(panel).findByRole("progressbar")).toBeInTheDocument();
    expect(retry).toHaveAttribute("aria-disabled", "true");
    expect(retry).toHaveFocus();
    release();
    expect(
      await within(panel).findByText("This view still could not be loaded")
    ).toBeInTheDocument();
    expect(retry).toHaveFocus();

    useAgentRuns([agentRunOf("1", { name: `${RUN_NAME}-1` })]);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(panel).toHaveFocus());
    expect(retry).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it("shows the stage's resource as YAML or JSON", async () => {
    useRun(running);
    useAgentRuns([agentRunOf("1")]);
    renderStage("1", "?tab=yaml");
    const editor = await screen.findByTestId("code-editor");
    await waitFor(() =>
      expect(editor).toHaveTextContent(`name: ${RUN_NAME}-stage-1`)
    );
    expect(editor).toHaveTextContent("kind: AgentRun");

    await userEvent.click(screen.getByRole("button", { name: /JSON/ }));
    await waitFor(() =>
      expect(screen.getByTestId("code-editor")).toHaveTextContent(
        `"name": "${RUN_NAME}-stage-1"`
      )
    );
  });

  it("offers a retry when the resource cannot be read", async () => {
    useRun(running);
    useAgentRuns([agentRunOf("1")]);
    // On the Hub the agent runs and the resource are one route: the agent
    // runs read it first, and only the view's own read fails.
    let listed = false;
    stubAgentic(server, {
      agentRunResources: ({ name }) => {
        if (listed) return agenticError(403);
        listed = true;
        return resourceOf(name);
      },
    });
    renderStage("1", "?tab=yaml");
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: /The YAML could not be loaded/,
      })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("opens on the skill loader's log when the stage failed there, though its pod still serves the logs live", async () => {
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "Failed", {
            startedAt: "2026-11-10T10:06:00Z",
          }),
        ],
        "Failed"
      )
    );
    useAgentRuns([agentRunOf("1", { phase: "Failed" })]);
    stubAgentic(server, {
      agentRunLogs: ({ container }) => ({
        [container]: { text: container === "agent" ? "" : "no skill\n" },
      }),
    });
    renderStage("1", "?tab=logs");
    await waitFor(() =>
      expect(fakeLogViewer.props?.data).toEqual(["no skill"])
    );
    expect(
      screen.getByRole("button", { name: "Container: Skill loader" })
    ).toBeVisible();
  });

  it("opens on Details, without Logs and Commits, with every capability off", async () => {
    // A read the previous test's page started as it ended arrives first.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    withoutCapabilities();
    const requests: string[] = [];
    const record = ({ request }: { request: Request }) => {
      requests.push(`${request.method} ${new URL(request.url).pathname}`);
    };
    server.events.on("request:start", record);
    try {
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      renderStage("1", "?tab=logs");
      await screen.findByRole("heading", {
        level: 1,
        name: "Prepare proposal",
      });
      // No transcript or logs source: Details, the live Transcript of the
      // running stage, and YAML; Details open.
      expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
        "Details",
        "Transcript",
        "YAML",
      ]);
      expect(screen.getByRole("tab", { name: "Details" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      await waitFor(() => expect(fact("Pod")).toHaveTextContent(/x7k2p/));
      expect(factTerms().slice(0, 3)).toEqual([
        "Agent",
        "Duration",
        "Approval",
      ]);
      expect(screen.queryByRole("heading", { name: "Commits" })).toBeNull();
      const served = [...Object.values(HUB_AGENTIC_PATHS), "/hub/applications"];
      expect(
        requests.filter(
          (request) =>
            !served.some((path) => request.split(" ")[1].startsWith(path))
        )
      ).toEqual([]);
    } finally {
      server.events.removeListener("request:start", record);
    }
  });

  it("cancels the whole run from the stage's Actions, once confirmed", async () => {
    const user = userEvent.setup();
    useRun(running);
    useAgentRuns([agentRunOf("1")]);
    const writes = recordAgenticWrites(server, "planRuns", {
      cancel: () => undefined,
    });
    renderStage("1");
    await user.click(await screen.findByRole("button", { name: "Actions" }));
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["Cancel run"]);
    await user.click(screen.getByRole("menuitem", { name: "Cancel run" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: /Cancel plan run\?/ })
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Commits already pushed stay.");
    await user.click(
      within(dialog).getByRole("button", { name: "Cancel run" })
    );
    await waitFor(() => expect(writes.cancel).toEqual([RUN_NAME]));
    // Focus moves to the status line, and is still there once the
    // dialog is gone.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.body).not.toHaveFocus();
    expect(document.activeElement).toHaveTextContent(/^Running\s*Stage 1 of 2/);
  });
});

describe("StageRunDetail through a Hub outage", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const advance = async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
    }
  };

  it("keeps the stage it read, says it could not be refreshed, and catches up once the Hub answers", async () => {
    // The query logs its failures.
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    let hub: "running" | "down" | "finished" = "running";
    stubAgentic(server, {
      planRuns: () =>
        hub === "down"
          ? agenticError(503, "The Hub is restarting.")
          : [
              hub === "running"
                ? running
                : run(
                    [
                      stage(1, "Prepare proposal", "Succeeded", {
                        startedAt: "2026-11-10T10:06:00Z",
                      }),
                      stage(2, "Migrate", "Succeeded"),
                    ],
                    "Succeeded"
                  ),
            ],
    });
    renderStage("1");
    await screen.findByRole("heading", {
      level: 1,
      name: "Prepare proposal",
    });
    expect(screen.getByText("Running")).toBeInTheDocument();

    hub = "down";
    await advance(7000);
    expect(
      await screen.findByRole("heading", {
        name: /The information shown could not be refreshed/,
      })
    ).toBeInTheDocument();
    expect(screen.getByText("The Hub is restarting.")).toBeInTheDocument();
    // What was read stays.
    expect(
      screen.getByRole("heading", { level: 1, name: "Prepare proposal" })
    ).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();

    // No focus, reload or click: the next poll reads the run again.
    hub = "finished";
    await advance(6000);
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", {
          name: /The information shown could not be refreshed/,
        })
      ).toBeNull()
    );
    expect(screen.getByText("Succeeded")).toBeInTheDocument();
    consoleError.mockRestore();
  });

  it("says that a run deleted since it was read is not found", async () => {
    let isDeleted = false;
    useAgentRuns([]);
    stubAgentic(server, {
      planRuns: () => (isDeleted ? [] : [running]),
      stageAgentRuns: () => (isDeleted ? [] : [agentRunOf("1")]),
    });
    renderStage("1");
    await screen.findByRole("heading", { level: 1, name: "Prepare proposal" });

    isDeleted = true;
    await advance(7000);
    expect(
      await screen.findByRole("heading", { name: "Plan run not found" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
  });
});
