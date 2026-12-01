import userEvent from "@testing-library/user-event";

import {
  agenticError,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { act, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  agentRunOf,
  awaiting,
  fact,
  probe,
  renderStage,
  resetTranscript,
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

afterEach(restoreScrollIntoView);

beforeEach(() => {
  mockGrantedScopes.all = true;
  resetTranscript();
  useAgentRuns([]);
});

describe("StageRunDetail", () => {
  it("is titled by the stage and links back to its run", async () => {
    useRun(awaiting);
    renderStage("1");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Prepare proposal" })
    ).toBeInTheDocument();
    const runLinks = screen.getAllByRole("link", {
      name: "Run #1: Java EE to Quarkus",
    });
    // The breadcrumb and the status line both lead to the run.
    expect(runLinks).toHaveLength(2);
    expect(runLinks[1]).toHaveAttribute("href", "/plan-runs/1");
    expect(runLinks[1].parentElement).toHaveTextContent(
      /^Stage 1 of 2 in Run #1: Java EE to Quarkus · Started November 10, 2026/
    );
  });

  it("links its agent with the stage page's trail", async () => {
    const user = userEvent.setup();
    useRun(awaiting);
    renderStage("1");
    await screen.findByRole("heading", { level: 1, name: "Prepare proposal" });
    await user.click(
      within(fact("Agent")).getByRole("link", {
        name: "Prepare proposal Agent",
      })
    );
    expect(await screen.findByText("Agent page")).toBeInTheDocument();
    expect(probe.location).toEqual({
      pathname: "/agents/1",
      state: {
        breadcrumbs: [
          { title: "Plan runs", path: "/plan-runs" },
          { title: "Run #1: Java EE to Quarkus", path: "/plan-runs/1" },
          { title: "Prepare proposal", path: "/plan-runs/1/stages/1" },
        ],
      },
    });
  });

  describe("page structure", () => {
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

    // PatternFly inline alerts have no role of their own.
    const alerts = () =>
      Array.from(document.querySelectorAll<HTMLElement>(".pf-v6-c-alert"));

    /** The page's top level: the header section, then the tabs section. */
    const tabsSection = () => screen.getByRole("tablist").closest("section");

    it.each([
      ["awaiting approval", "1", false],
      ["failed", "1", true],
      ["pending", "2", false],
    ] as const)(
      "puts nothing between the header and the tabs of a stage %s",
      async (_label, stageId, isFailed) => {
        useRun(isFailed ? failed : awaiting);
        useAgentRuns([agentRunOf("1", { phase: "Succeeded" })]);
        renderStage(stageId);
        const title = await screen.findByRole("heading", { level: 1 });
        const header = title.closest(".pf-v6-c-page__main-section");
        await waitFor(() => expect(alerts()).toHaveLength(1));
        expect(header?.nextElementSibling).toBe(tabsSection());
        // The alert and the context window are tab content.
        expect(
          screen.getByRole("tabpanel", { name: "Details" })
        ).toContainElement(alerts()[0]);
        expect(header).not.toHaveTextContent(/Context window/);
      }
    );

    it("names the one application of the run in the header, keeping the trail", async () => {
      useRun(awaiting);
      renderStage("1");
      const title = await screen.findByRole("heading", { level: 1 });
      const header = title.closest(
        ".pf-v6-c-page__main-section"
      ) as HTMLElement;
      const link = within(header).getByRole("link", {
        name: "Customer Management",
      });
      expect(link).toHaveAttribute("href", "/applications/1");
      expect(link.parentElement).toHaveTextContent(
        /^Application: Customer Management$/
      );
      // No Select, and the URL stays as it was.
      expect(
        within(header).queryByRole("button", { name: /^Application:/ })
      ).toBeNull();
      expect(probe.search).toBe("");
      // The application row comes before the status line.
      const statusLine = within(header).getByText(/^Stage 1 of 2 in/);
      expect(
        link.compareDocumentPosition(statusLine) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("puts the application Select of a run on several applications first in the header", async () => {
      useRun({
        ...awaiting,
        applications: [
          { id: 1, name: "Customer Management" },
          { id: 2, name: "Inventory Service" },
        ],
      });
      renderStage("1");
      const title = await screen.findByRole("heading", { level: 1 });
      const header = title.closest(
        ".pf-v6-c-page__main-section"
      ) as HTMLElement;
      const toggle = await within(header).findByRole("button", {
        name: "Application: Customer Management",
      });
      expect(
        within(header).queryByRole("link", { name: "Customer Management" })
      ).toBeNull();
      const statusLine = within(header).getByText(/^Stage 1 of 2 in/);
      expect(
        toggle.compareDocumentPosition(statusLine) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("opens every tab of a stage awaiting approval with its alert, View logs on Details only", async () => {
      useRun(awaiting);
      useAgentRuns([agentRunOf("1", { phase: "AwaitingApproval" })]);
      renderStage("1");
      const alertTitle = /Prepare proposal needs approval/;
      expect(await screen.findByText(alertTitle)).toBeVisible();
      expect(screen.getByRole("link", { name: "View logs" })).toBeVisible();
      for (const name of ["Transcript", "Logs", "YAML"]) {
        await userEvent.click(screen.getByRole("tab", { name }));
        const panel = screen.getByRole("tabpanel", { name });
        expect(within(panel).getByText(alertTitle)).toBeVisible();
        expect(
          within(panel).getByRole("button", { name: "Approve and continue" })
        ).toBeVisible();
        expect(
          within(panel).queryByRole("link", { name: "View logs" })
        ).toBeNull();
        // The alert has its own section, before the view's.
        const section = within(panel)
          .getByText(alertTitle)
          .closest(".pf-v6-c-page__main-section");
        expect(section?.parentElement).toBe(panel);
        expect(section?.nextElementSibling).toHaveClass(
          "pf-v6-c-page__main-section"
        );
      }
    });

    it("opens every tab of a failed stage with its alert and Run migration plan", async () => {
      useRun(failed);
      useAgentRuns([agentRunOf("1", { phase: "Failed" })]);
      renderStage("1", "?tab=logs");
      const panel = await screen.findByRole("tabpanel", { name: "Logs" });
      expect(
        await within(panel).findByText(
          "Error: Unable to resolve dependency tree."
        )
      ).toBeVisible();
      expect(
        within(panel).getByRole("button", { name: "Run migration plan" })
      ).toBeVisible();
      expect(
        within(panel).queryByRole("link", { name: "View logs" })
      ).toBeNull();
    });

    it("keeps an alert with no decision for this user on Details", async () => {
      mockGrantedScopes.all = false;
      useRun(awaiting);
      useAgentRuns([agentRunOf("1", { phase: "AwaitingApproval" })]);
      renderStage("1");
      expect(await screen.findByText(/Waiting for approval/)).toBeVisible();
      await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
      await screen.findByRole("region", { name: "Agent log" });
      expect(screen.queryByText(/Waiting for approval/)).toBeNull();
      expect(alerts()).toHaveLength(0);
    });

    it("keeps a failed alert on Details when this user cannot run the plan", async () => {
      mockGrantedScopes.all = false;
      useRun(failed);
      useAgentRuns([agentRunOf("1", { phase: "Failed" })]);
      renderStage("1");
      const details = await screen.findByRole("tabpanel", { name: "Details" });
      expect(
        await within(details).findByText(
          "Error: Unable to resolve dependency tree."
        )
      ).toBeVisible();
      expect(
        within(details).getByRole("link", { name: "View logs" })
      ).toBeVisible();
      expect(
        within(details).queryByRole("button", { name: "Run migration plan" })
      ).toBeNull();

      await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
      await screen.findByRole("region", { name: "Agent log" });
      expect(alerts()).toHaveLength(0);
      expect(screen.queryByRole("link", { name: "View logs" })).toBeNull();
    });

    it("says the Agent run refreshes, and when, only while the stage runs", async () => {
      const withStatus = (status: "Running" | "Succeeded") =>
        run(
          [
            stage(1, "Prepare proposal", status, {
              startedAt: "2026-11-10T10:06:00Z",
            }),
          ],
          status
        );
      useRun(withStatus("Running"));
      useAgentRuns([agentRunOf("1")]);
      const { unmount } = renderStage("1");
      const heading = await screen.findByRole("heading", {
        level: 2,
        name: "Agent run",
      });
      const description = await screen.findByText(
        /^Refreshes while the agent runs. Updated (just now|\d+ seconds? ago).$/
      );
      expect(heading.parentElement).toContainElement(description);
      unmount();

      useRun(withStatus("Succeeded"));
      useAgentRuns([agentRunOf("1", { phase: "Succeeded" })]);
      renderStage("1");
      await screen.findByRole("heading", { level: 2, name: "Agent run" });
      await waitFor(() => expect(fact("Turns")).toHaveTextContent("14 of 50"));
      expect(screen.queryByText(/Refreshes while the agent runs/)).toBeNull();
    });

    it("explains a pending stage on Details only", async () => {
      useRun(awaiting);
      renderStage("2");
      const reason = "This stage starts after Prepare proposal is approved.";
      expect(await screen.findByText(reason)).toBeVisible();
      for (const name of ["Transcript", "Logs", "YAML"]) {
        await userEvent.click(screen.getByRole("tab", { name }));
        expect(screen.queryByText(reason)).toBeNull();
      }
    });

    it("says Not run for a stage that never ran once the run ended, Pending while it runs", async () => {
      useRun(failed);
      const { unmount } = renderStage("2");
      const title = await screen.findByRole("heading", { level: 1 });
      const header = title.closest(
        ".pf-v6-c-page__main-section"
      ) as HTMLElement;
      expect(
        await within(header).findByText(/^Stage 2 of 2 in/)
      ).toBeInTheDocument();
      expect(within(header).getByText("Not run")).toBeInTheDocument();
      expect(within(header).queryByText("Pending")).toBeNull();
      unmount();

      useRun(awaiting);
      renderStage("2");
      const runningHeader = (
        await screen.findByRole("heading", { level: 1 })
      ).closest(".pf-v6-c-page__main-section") as HTMLElement;
      expect(
        await within(runningHeader).findByText("Pending")
      ).toBeInTheDocument();
      expect(within(runningHeader).queryByText("Not run")).toBeNull();
    });

    it("says a stage whose agent run waits for its pod is starting, with the controller's reason", async () => {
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
      expect(
        await screen.findByRole("heading", {
          name: "Info alert: This stage is starting.",
        })
      ).toBeVisible();
      expect(
        screen.queryByText("This stage starts when the run starts.")
      ).toBeNull();
      expect(
        await screen.findByText(`The agent is starting: ${reason}`)
      ).toBeVisible();
      expect(fact("Pod")).toHaveTextContent("run-1-stage-1");
      expect(fact("Turns")).toHaveTextContent("Not reported yet");

      // Its YAML holds the AgentRun.
      await userEvent.click(screen.getByRole("tab", { name: "YAML" }));
      const editor = await screen.findByTestId("code-editor");
      await waitFor(() =>
        expect(editor).toHaveTextContent("name: run-1-stage-1")
      );
      expect(
        screen.queryByText("The YAML appears when this stage starts.")
      ).toBeNull();
    });

    it("says a held run's stage is on hold, with the run's reason, as the plan run page does", async () => {
      // Held by the stage's own Agent (not Ready), the controller keeps the
      // stage's agent run Running, even once its pod has ended. Held by
      // another stage's Agent, the agent run ends as usual and its page says
      // nothing of the hold.
      const reason = 'AgentWorkflow "java-ee-to-quarkus" is not Ready';
      useRun({ ...running, heldReason: reason });
      useAgentRuns([agentRunOf("1")]);
      const { unmount } = renderStage("1");
      const header = (await screen.findByRole("heading", { level: 1 })).closest(
        ".pf-v6-c-page__main-section"
      ) as HTMLElement;
      expect(
        await within(header).findByText(/^Stage 1 of 2 in/)
      ).toHaveTextContent(
        `Stage 1 of 2 in Run #1: Java EE to Quarkus · On hold: ${reason}`
      );
      expect(within(header).getByText("Running")).toBeInTheDocument();
      expect(within(header).queryByText(/Started/)).toBeNull();
      const heading = await screen.findByRole("heading", {
        level: 2,
        name: "Agent run",
      });
      expect(heading.parentElement).toHaveTextContent(`On hold: ${reason}`);
      expect(screen.queryByText(/Refreshes while the agent runs/)).toBeNull();
      unmount();

      // A stage the run has not reached is not on hold.
      renderStage("2");
      const pendingHeader = (
        await screen.findByRole("heading", { level: 1 })
      ).closest(".pf-v6-c-page__main-section") as HTMLElement;
      expect(
        await within(pendingHeader).findByText(/^Stage 2 of 2 in/)
      ).toBeInTheDocument();
      expect(within(pendingHeader).queryByText(/On hold/)).toBeNull();
    });

    it("says On hold on the stage whose agent run the controller could not create, not that it starts after the previous one", async () => {
      const reason =
        'Failed to create AgentRun for stage "2": admission webhook denied the request';
      useRun({
        ...run(
          [
            stage(1, "Prepare proposal", "Succeeded", {
              startedAt: "2026-11-10T10:06:00Z",
            }),
            stage(2, "Migrate", "Pending"),
          ],
          "Running"
        ),
        heldReason: reason,
      });
      useAgentRuns([agentRunOf("1", { phase: "Succeeded" })]);
      const { unmount } = renderStage("2");
      const header = (await screen.findByRole("heading", { level: 1 })).closest(
        ".pf-v6-c-page__main-section"
      ) as HTMLElement;
      await waitFor(() =>
        expect(within(header).getByText(/^Stage 2 of 2 in/)).toHaveTextContent(
          `Stage 2 of 2 in Run #1: Java EE to Quarkus · On hold: ${reason}`
        )
      );
      expect(within(header).getByText("Pending")).toBeInTheDocument();
      expect(
        screen.queryByText("This stage starts after Prepare proposal finishes.")
      ).toBeNull();
      unmount();

      // The stage it finished is not held.
      renderStage("1");
      const doneHeader = (
        await screen.findByRole("heading", { level: 1 })
      ).closest(".pf-v6-c-page__main-section") as HTMLElement;
      expect(
        await within(doneHeader).findByText(/^Stage 1 of 2 in/)
      ).toBeInTheDocument();
      expect(within(doneHeader).queryByText(/On hold/)).toBeNull();
    });
  });

  describe("tabs", () => {
    it("opens Details by default and keeps the open tab in the URL", async () => {
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      renderStage("1");
      const details = await screen.findByRole("tab", { name: "Details" });
      expect(details).toHaveAttribute("aria-selected", "true");
      expect(
        screen.getByRole("heading", { level: 2, name: "Instructions" })
      ).toBeInTheDocument();
      // The same live sentence as the other views of a running stage.
      expect(
        await screen.findByText(
          /^Refreshes while the agent runs. Updated (just now|\d+ seconds? ago).$/
        )
      ).toBeInTheDocument();

      await userEvent.click(screen.getByRole("tab", { name: "YAML" }));
      expect(probe.search).toBe("?tab=yaml");
      expect(screen.getByRole("tab", { name: "YAML" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      // Only the open tab renders.
      expect(
        screen.queryByRole("heading", { name: "Instructions" })
      ).toBeNull();
    });

    it("has Details, Transcript, Logs and YAML, in that order", async () => {
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      renderStage("1", "?tab=logs");
      expect(
        (await screen.findAllByRole("tab")).map((tab) => tab.textContent)
      ).toEqual(["Details", "Transcript", "Logs", "YAML"]);
      expect(screen.getByRole("tab", { name: "Logs" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
    });

    it("falls back to Details for an unknown tab", async () => {
      useRun(running);
      renderStage("1", "?tab=transcripts");
      expect(
        await screen.findByRole("tab", { name: "Details" })
      ).toHaveAttribute("aria-selected", "true");
    });

    const tabNames = async () =>
      (await screen.findAllByRole("tab")).map((tab) => tab.textContent);

    it("leaves Transcript out on a server without a transcript source", async () => {
      withCapabilities({ agentRunTranscript: false });
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      renderStage("1", "?tab=transcript");
      expect(await tabNames()).toEqual(["Details", "Logs", "YAML"]);
      // A link to the hidden tab opens Details.
      expect(screen.getByRole("tab", { name: "Details" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
    });

    it("leaves Logs and every way into it out on a server without logs", async () => {
      withCapabilities({ agentRunLogs: false });
      setTranscript({ status: "skipped", skipReason: "approve mode" });
      useRun(awaiting);
      useAgentRuns([agentRunOf("1", { phase: "AwaitingApproval" })]);
      renderStage("1", "?tab=logs");
      expect(await tabNames()).toEqual(["Details", "Transcript", "YAML"]);
      expect(screen.getByRole("tab", { name: "Details" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      // The alert keeps its decision, without View logs, and asks to check
      // the commits only.
      expect(
        await screen.findByRole("button", { name: "Approve and continue" })
      ).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "View logs" })).toBeNull();
      expect(
        screen.getByText(/Check its commits, then approve to start Migrate\./)
      ).toBeInTheDocument();
      expect(screen.queryByText(/logs and commits/)).toBeNull();
      // A transcript that was not recorded does not point to the logs.
      await userEvent.click(screen.getByRole("tab", { name: "Transcript" }));
      expect(
        await screen.findByText(
          "Stages that require approval are not recorded."
        )
      ).toBeInTheDocument();
      expect(
        screen.queryByText("The logs show what the agent did.")
      ).toBeNull();
      expect(screen.queryByRole("button", { name: "View logs" })).toBeNull();
    });

    it("keeps Details and YAML on a server with neither", async () => {
      withCapabilities({ agentRunTranscript: false, agentRunLogs: false });
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      renderStage("1", "?tab=logs");
      expect(await tabNames()).toEqual(["Details", "YAML"]);
      expect(screen.getByRole("tab", { name: "Details" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
    });
  });

  it("moves focus to the status line once an approval is done", async () => {
    const user = userEvent.setup();
    useRun(awaiting);
    useAgentRuns([agentRunOf("1", { phase: "AwaitingApproval" })]);
    const writes = recordAgenticWrites(server, "planRuns", {
      approve: () => awaiting as never,
    });
    renderStage("1");
    await user.click(
      await screen.findByRole("button", { name: "Approve and continue" })
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Approve and continue",
      })
    );
    await waitFor(() =>
      expect(writes.approve).toEqual([{ runId: "1", stageId: "1" }])
    );
    const header = screen
      .getByRole("heading", { level: 1 })
      .closest(".pf-v6-c-page__main-section") as HTMLElement;
    const statusLine = header.querySelector("[tabindex='-1']");
    expect(statusLine).toHaveTextContent("Action required");
    await waitFor(() => expect(statusLine).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(statusLine).toHaveFocus();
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
    const header = (await screen.findByRole("heading", {
      level: 1,
      name: "Prepare proposal",
    })) as HTMLElement;
    const headerSection = header.closest(
      ".pf-v6-c-page__main-section"
    ) as HTMLElement;
    expect(within(headerSection).getByText("Running")).toBeInTheDocument();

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
    expect(within(headerSection).getByText("Running")).toBeInTheDocument();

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
    expect(within(headerSection).getByText("Succeeded")).toBeInTheDocument();
    consoleError.mockRestore();
  });
});
