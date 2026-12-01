import userEvent from "@testing-library/user-event";

import { withCapabilities } from "@app/test-config/capabilities";
import { screen, waitFor, within } from "@app/test-config/test-utils";

import {
  agentRunOf,
  awaiting,
  fact,
  renderStage,
  resetTranscript,
  restoreScrollIntoView,
  run,
  running,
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
  it("has the stage facts and the facts of its agent run", async () => {
    useRun(awaiting);
    useAgentRuns([agentRunOf("1", { phase: "Succeeded" })]);
    renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Pod")).toHaveTextContent("run-1-stage-1-x7k2p");
    expect(
      screen.getAllByRole("term").map((term) => term.textContent?.trim())
    ).toEqual([
      "Agent",
      "Duration",
      "Approval",
      "Model ID",
      "Pod",
      "Turns",
      "Compactions",
      "Tokens",
      "Cost",
      "Context window",
    ]);
    // The agent run's facts are their own section, after the stage's.
    const section = screen.getByRole("heading", { level: 2, name: "Agent run" })
      .parentElement?.parentElement as HTMLElement;
    expect(
      within(section)
        .getAllByRole("term")
        .map((term) => term.textContent?.trim())
    ).toEqual([
      "Model ID",
      "Pod",
      "Turns",
      "Compactions",
      "Tokens",
      "Cost",
      "Context window",
    ]);
    expect(
      within(fact("Agent")).getByRole("link", {
        name: "Prepare proposal Agent",
      })
    ).toHaveAttribute("href", "/agents/1");
    expect(fact("Model ID")).toHaveTextContent("claude-3-7-sonnet");
    expect(fact("Duration")).toHaveTextContent("9m");
    expect(fact("Approval")).toHaveTextContent("Required after this stage");
    expect(fact("Turns")).toHaveTextContent("14 of 50");
    expect(fact("Compactions")).toHaveTextContent("1");
    expect(fact("Tokens")).toHaveTextContent("1.24M input, 48.2K output");
    expect(fact("Cost")).toHaveTextContent("$3.42");
  });

  it("says Not reported for usage the run does not report", async () => {
    useRun(awaiting);
    useAgentRuns([
      agentRunOf("1", {
        podName: undefined,
        usage: { inputTokens: 900, compactions: 0 },
      }),
    ]);
    renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    await screen.findByText("900 input");
    for (const term of ["Model ID", "Turns", "Cost", "Pod"]) {
      expect(fact(term)).toHaveTextContent("Not reported");
    }
    expect(fact("Compactions")).toHaveTextContent("None");
    expect(fact("Tokens")).toHaveTextContent("900 input");
  });

  it("says a passed gate was approved, or that no approval was recorded", async () => {
    const finished = {
      startedAt: "2026-11-10T10:06:00Z",
      requiresApproval: true,
    };
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "Succeeded", {
            ...finished,
            approvedAt: "2026-11-10T10:20:00Z",
          }),
          // An unattended run passes the gate without an approval record.
          stage(2, "Migrate", "Succeeded", finished),
        ],
        "Succeeded"
      )
    );
    const { unmount } = renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Approval")).toHaveTextContent(/^Approved November 10, 2026/);
    unmount();

    renderStage("2");
    await screen.findByRole("heading", { level: 1, name: "Migrate" });
    expect(fact("Approval")).toHaveTextContent("No approval recorded");
  });

  it("reads the approval mode of a gated stage that succeeded where approvals are live", async () => {
    // Live answers are not recorded: "No approval recorded" would say
    // nobody approved.
    withCapabilities({ stageApproval: false });
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "Succeeded", {
            startedAt: "2026-11-10T10:06:00Z",
            requiresApproval: true,
          }),
        ],
        "Succeeded"
      )
    );
    renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Approval")).toHaveTextContent(
      "Before each action, while the stage runs"
    );
  });

  it("says approval is required for a stage waiting for it, even if its definition has no gate", async () => {
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "AwaitingApproval", {
            startedAt: "2026-11-10T10:06:00Z",
          }),
        ],
        "AwaitingApproval"
      )
    );
    renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Approval")).toHaveTextContent("Required after this stage");
  });

  it("says Not finished for a running duration it cannot read yet, Unavailable once it ended", async () => {
    // The awaiting stage has no agent message to stop the clock.
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "AwaitingApproval", {
            startedAt: "2026-11-10T10:06:00Z",
          }),
        ],
        "AwaitingApproval"
      )
    );
    const { unmount } = renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Duration")).toHaveTextContent("Not finished");
    unmount();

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
    renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Duration")).toHaveTextContent("Unavailable");
  });

  it("keeps the gate ahead of a gated stage that failed", async () => {
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "Failed", {
            startedAt: "2026-11-10T10:06:00Z",
            requiresApproval: true,
          }),
        ],
        "Failed"
      )
    );
    renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Approval")).toHaveTextContent("Required after this stage");
  });

  it("lists commits with a count, and no activity section", async () => {
    useRun(awaiting);
    renderStage("1");
    // The transcript replaces Activity.
    await screen.findByRole("heading", { level: 2, name: "Instructions" });
    expect(screen.queryByRole("heading", { name: "Activity" })).toBeNull();

    expect(
      screen.getByRole("heading", { level: 2, name: "Commits (2)" })
    ).toBeInTheDocument();
    const commits = screen.getByRole("grid", { name: "Commits" });
    expect(within(commits).getByText("007a69cafe")).toBeInTheDocument();
    expect(
      within(commits).getByRole("link", { name: /b2c3d4e5f6a1/ })
    ).toHaveAttribute("href", "https://git.example.com/commit/b2c3d4e5f6a1");
  });

  it("shows the first line of the output in the alert, and no raw output", async () => {
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "Failed", {
            startedAt: "2026-11-10T10:06:00Z",
            completedAt: "2026-11-10T10:15:00Z",
            output: "Error: Unable to resolve dependency tree.\nat line 2",
            commits: [],
          }),
          stage(2, "Migrate", "Pending"),
        ],
        "Failed"
      )
    );
    renderStage("1");
    // The alert has the first line; the rest is in the logs and the YAML
    // (terminationData.stopReason), not repeated on Details.
    expect(
      await screen.findByText("Error: Unable to resolve dependency tree.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/at line 2/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Show output" })).toBeNull();

    expect(screen.getByText("This stage made no commits.")).toBeVisible();
  });

  it("says a running stage has no commits yet", async () => {
    useRun(
      run(
        [
          stage(1, "Prepare proposal", "Running", {
            startedAt: "2026-11-10T10:06:00Z",
            commits: [],
          }),
        ],
        "Running"
      )
    );
    renderStage("1");
    expect(await screen.findByText("No commits yet.")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Commits" })
    ).toBeInTheDocument();
  });

  it("explains a pending stage and leaves out its commits", async () => {
    useRun(awaiting);
    renderStage("2");
    expect(
      await screen.findByText(
        "This stage starts after Prepare proposal is approved."
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/^Stage 2 of 2 in/).textContent).not.toMatch(
      /Started/
    );
    // No agent run yet: the stage facts only, and no context row.
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual(
      ["Agent", "Duration", "Approval"]
    );
    expect(fact("Duration")).toHaveTextContent("Not started");
    expect(fact("Approval")).toHaveTextContent("Not required");
    expect(screen.queryByText("Context window")).toBeNull();
    expect(
      screen.getByRole("heading", { level: 2, name: "Instructions" })
    ).toBeInTheDocument();
    expect(screen.getByText("Do Migrate.")).toBeInTheDocument();
    expect(screen.getByText("Then report.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^Commits/ })).toBeNull();
  });

  it("offers no decision without the scope to approve", async () => {
    mockGrantedScopes.all = false;
    useRun(awaiting);
    renderStage("1");
    expect(
      await screen.findByText(
        "Prepare proposal Agent finished Prepare proposal. Waiting for approval."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Approve and continue" })
    ).toBeNull();
  });

  it("leaves Skills out on a server that reports no run's skills", async () => {
    withCapabilities({ runSkills: false });
    useRun(awaiting);
    renderStage("1");
    expect(
      await screen.findByRole("heading", { level: 2, name: "Instructions" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Skills" })).toBeNull();
    expect(
      screen.queryByText(
        "This server does not report the skills of a stage yet."
      )
    ).toBeNull();
  });

  it("says the skills of a run without a snapshot are unavailable", async () => {
    useRun(awaiting);
    renderStage("1");
    const section = await screen.findByRole("region", { name: "Skills" });
    expect(section).toHaveTextContent(
      /^SkillsUnavailableThis server does not report the skills of a stage yet.$/
    );
  });

  describe("tabs", () => {
    it("shows the context window as the last Details fact, with its help", async () => {
      useRun(awaiting);
      useAgentRuns([
        agentRunOf("1", {
          phase: "Succeeded",
          usage: { contextUsed: 190_000, contextSize: 200_000 },
        }),
      ]);
      renderStage("1");
      const bar = await screen.findByRole("progressbar", {
        name: "Context window",
      });
      expect(fact("Context window")).toContainElement(bar);
      expect(fact("Context window")).toHaveTextContent(
        "190K of 200K tokens (95%)"
      );
      // The bar is neutral at every level.
      expect(bar).toHaveAttribute(
        "aria-valuetext",
        "190K of 200K tokens (95%)"
      );
      expect(bar.closest(".pf-v6-c-progress")?.className).not.toMatch(
        /pf-m-(warning|danger)/
      );
      // The same help as the plan run's Stages table.
      await userEvent.click(
        screen.getByRole("button", { name: "More information about context" })
      );
      expect(
        await screen.findByText(
          "How full the agent's context window is. The agent compacts it automatically when it gets full."
        )
      ).toBeVisible();

      // The other tabs are the views: no context window there.
      await userEvent.click(screen.getByRole("tab", { name: "YAML" }));
      expect(screen.queryByRole("progressbar")).toBeNull();
      expect(screen.queryByText("Context window")).toBeNull();
    });

    it("shows the verdict on the tree an ended agent run pushed, with its help", async () => {
      // The harness's check failed, yet the stage Succeeded: the verdict
      // never changes the status.
      useRun(awaiting);
      useAgentRuns([
        agentRunOf("1", {
          phase: "Succeeded",
          verification: {
            result: "failed",
            reason: "Test failed: mvn -q verify",
            commit: "4f2a9c1e7b3d5a6f8e9d0c1b2a3f4e5d6c7b8a9f",
          },
        }),
      ]);
      renderStage("1");
      await screen.findByRole("heading", { level: 1 });
      const verification = await waitFor(() => fact("Verification"));
      expect(verification).toHaveTextContent(
        "FailedOn commit 4f2a9c1e7b3d: Test failed: mvn -q verify"
      );
      // The outcome leads the agent run's facts; the context window stays last.
      const terms = screen
        .getAllByRole("term")
        .map((term) => term.textContent?.trim());
      expect(terms.slice(3, 5)).toEqual(["Verification", "Model ID"]);
      expect(terms[terms.length - 1]).toBe("Context window");
      await userEvent.click(
        screen.getByRole("button", {
          name: "More information about verification",
        })
      );
      expect(
        await screen.findByText(/runs the commands in the Verification section/)
      ).toBeVisible();
    });

    it("claims no verdict for a running agent run, nor one the UI does not know", async () => {
      useRun(awaiting);
      useAgentRuns([agentRunOf("1")]);
      const { unmount } = renderStage("1");
      await screen.findByRole("heading", { level: 1 });
      await screen.findByText("run-1-stage-1-x7k2p");
      expect(screen.queryByText("Verification")).toBeNull();
      unmount();

      useAgentRuns([
        agentRunOf("1", {
          phase: "Succeeded",
          verification: { result: "unknown" },
        }),
      ]);
      renderStage("1");
      const verification = await waitFor(() => fact("Verification"));
      expect(verification).toHaveTextContent(/^Unknown$/);
    });

    it("says a running stage has no usage yet, never Not reported", async () => {
      useRun(running);
      useAgentRuns([
        agentRunOf("1", {
          usage: {
            contextSize: 200_000,
            maxTurns: 50,
            model: "claude-3-7-sonnet",
          },
        }),
      ]);
      renderStage("1");
      await waitFor(() =>
        expect(fact("Turns")).toHaveTextContent("Not reported yet")
      );
      expect(fact("Context window")).toHaveTextContent("Not reported yet");
      expect(screen.queryByRole("progressbar")).toBeNull();
      expect(fact("Tokens")).toHaveTextContent("Not reported yet");
      expect(fact("Cost")).toHaveTextContent("Not reported yet");
      expect(fact("Model ID")).toHaveTextContent("claude-3-7-sonnet");
      expect(screen.queryByText("Not reported")).toBeNull();
    });

    it("says the context is not reported, or unavailable", async () => {
      useRun(running);
      // Tokens are reported, the context is not (an unmetered model).
      useAgentRuns([agentRunOf("1", { usage: { inputTokens: 10 } })]);
      const { unmount } = renderStage("1");
      expect(await screen.findByText("Context window")).toBeInTheDocument();
      expect(await screen.findAllByText("Not reported")).not.toHaveLength(0);
      expect(screen.queryByRole("progressbar")).toBeNull();
      unmount();

      useAgentRuns("error");
      renderStage("1");
      expect(await screen.findAllByText("Unavailable")).not.toHaveLength(0);
    });
  });
});
