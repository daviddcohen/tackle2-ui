import userEvent from "@testing-library/user-event";

import { screen, waitFor, within } from "@app/test-config/test-utils";

import {
  agentRunOf,
  awaiting,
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
  it("asks to check the logs and commits, and links its Logs tab", async () => {
    useRun(awaiting);
    renderStage("1");
    expect(
      await screen.findByText(
        "Prepare proposal Agent finished Prepare proposal. Check its logs and commits, then approve to start Migrate."
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Review stage" })).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "View logs" }));
    expect(probe.search).toBe("?tab=logs");
    expect(screen.getByRole("tab", { name: "Logs" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  });

  it("lands focus on the log after View logs, scrolled into view", async () => {
    const scrollIntoView = jest.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    useRun(awaiting);
    useAgentRuns([agentRunOf("1", { phase: "AwaitingApproval" })]);
    renderStage("1");
    await userEvent.click(
      await screen.findByRole("link", { name: "View logs" })
    );
    const log = await screen.findByRole("region", { name: "Agent log" });
    await waitFor(() => expect(log).toHaveFocus());
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });

    // Opening the tab by hand later does not move focus.
    await userEvent.click(screen.getByRole("tab", { name: "Details" }));
    await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
    await screen.findByRole("region", { name: "Agent log" });
    expect(screen.getByRole("tab", { name: "Logs" })).toHaveFocus();
  });

  it("focuses the Logs tab panel when the log cannot show yet, and never the log later", async () => {
    // The query logs the failure to read the agent runs.
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    Element.prototype.scrollIntoView = jest.fn();
    useRun(awaiting);
    useAgentRuns("error");
    renderStage("1");
    await userEvent.click(
      await screen.findByRole("link", { name: "View logs" })
    );
    const panel = await screen.findByRole("tabpanel", { name: "Logs" });
    await waitFor(() => expect(panel).toHaveFocus());

    // The agent run arrives later: focus stays where the user put it.
    useAgentRuns([agentRunOf("1", { phase: "AwaitingApproval" })]);
    const tryAgain = await within(panel).findByRole("button", {
      name: "Try again",
    });
    tryAgain.focus();
    await userEvent.keyboard("{Enter}");
    const log = await screen.findByRole("region", { name: "Agent log" });
    expect(log).not.toHaveFocus();
    consoleError.mockRestore();
  });

  it("brings the log of a failed stage opened on its Logs tab into view, without moving focus", async () => {
    const scrollIntoView = jest.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const failed = (status: "Failed" | "Running") =>
      run(
        [
          stage(1, "Prepare proposal", status, {
            startedAt: "2026-11-10T10:06:00Z",
          }),
        ],
        status
      );
    useRun(failed("Failed"));
    useAgentRuns([agentRunOf("1", { phase: "Failed" })]);
    const { unmount } = renderStage("1", "?tab=logs");
    const log = await screen.findByRole("region", { name: "Agent log" });
    await waitFor(() =>
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" })
    );
    expect(log).not.toHaveFocus();

    // Only once: opening the tab again by hand does not scroll.
    scrollIntoView.mockClear();
    await userEvent.click(screen.getByRole("tab", { name: "Details" }));
    await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
    await screen.findByRole("region", { name: "Agent log" });
    expect(scrollIntoView).not.toHaveBeenCalled();
    unmount();

    // A stage that did not fail opens where it is.
    useRun(failed("Running"));
    useAgentRuns([agentRunOf("1")]);
    renderStage("1", "?tab=logs");
    await screen.findByRole("region", { name: "Agent log" });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  describe("tabs", () => {
    it("opens the logs from a transcript that was not recorded", async () => {
      setTranscript({
        status: "skipped",
        skipReason: "approve mode",
      });
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      renderStage("1", "?tab=transcript");
      await userEvent.click(
        await screen.findByRole("button", { name: "View logs" })
      );
      expect(probe.search).toBe("?tab=logs");
      expect(screen.getByRole("tab", { name: "Logs" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      // Focus follows to the log, not to the page body.
      Element.prototype.scrollIntoView = jest.fn();
      await waitFor(() =>
        expect(screen.getByRole("region", { name: "Agent log" })).toHaveFocus()
      );
    });
  });
});
