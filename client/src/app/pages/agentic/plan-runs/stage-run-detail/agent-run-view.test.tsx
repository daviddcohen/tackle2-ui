import userEvent from "@testing-library/user-event";
import codeEditorStyles from "@patternfly/react-styles/css/components/CodeEditor/code-editor";

import {
  agenticError,
  stubAgentic,
  stubAgenticError,
} from "@app/test-config/agentic-stubs";
import { fakeLogViewer } from "@app/test-config/fake-log-viewer";
import { screen, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { FULL_HEIGHT_FLOOR_CLASS } from "../../components/agent-run/full-height-view";

import {
  agentRunOf,
  awaiting,
  fact,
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
  describe("tabs", () => {
    it("shows the messages of a stage that was not recorded on its Transcript tab", async () => {
      setTranscript({
        status: "skipped",
        skipReason: "approve mode",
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
      expect(
        screen.getByText(/These are the agent's messages from the live session/)
      ).toBeVisible();
    });

    it("says when each view of a pending stage appears", async () => {
      useRun(running);
      const { unmount } = renderStage("2", "?tab=transcript");
      expect(
        await screen.findByText(
          "The transcript appears when this stage starts."
        )
      ).toBeInTheDocument();
      unmount();
      renderStage("2", "?tab=logs");
      expect(
        await screen.findByText("The logs appear when this stage starts.")
      ).toBeInTheDocument();
    });

    it("says the agent never started on each view of a stage its ended run never reached", async () => {
      useRun(
        run(
          [
            stage(1, "Prepare proposal", "Failed", {
              startedAt: "2026-11-10T10:06:00Z",
              output: "Error: Unable to resolve dependency tree.",
            }),
            stage(2, "Migrate", "Pending"),
          ],
          "Failed"
        )
      );
      for (const tab of ["transcript", "logs", "yaml"]) {
        const { unmount } = renderStage("2", `?tab=${tab}`);
        expect(
          await screen.findByText("The agent did not start for this stage.")
        ).toBeInTheDocument();
        expect(
          screen.queryByText(/appears? when this stage starts/)
        ).toBeNull();
        unmount();
      }
    });

    it("waits for the agent of a running stage whose agent run is not listed yet", async () => {
      useRun(running);
      // beforeEach: the plan run lists no agent runs yet.
      const { unmount } = renderStage("1", "?tab=logs");
      expect(
        await screen.findByText("Waiting for the agent to start.")
      ).toBeInTheDocument();
      expect(screen.getByText(/Refreshes while the agent runs/)).toBeVisible();
      expect(
        screen.queryByText("The logs appear when this stage starts.")
      ).toBeNull();
      unmount();

      renderStage("1");
      await waitFor(() =>
        expect(fact("Turns")).toHaveTextContent("Not reported yet")
      );
      expect(fact("Cost")).toHaveTextContent("Not reported yet");
    });

    it("says the agent never started for a finished stage without an agent run", async () => {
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
      renderStage("1", "?tab=transcript");
      expect(
        await screen.findByText("The agent did not start for this stage.")
      ).toBeInTheDocument();
      expect(screen.queryByText(/Refreshes while the agent runs/)).toBeNull();
    });

    it("shows the stage's resource as YAML or JSON, without managed fields", async () => {
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      renderStage("1", "?tab=yaml");
      const editor = await screen.findByTestId("code-editor");
      await waitFor(() =>
        expect(editor).toHaveTextContent("name: run-1-stage-1")
      );
      expect(editor).toHaveTextContent("kind: AgentRun");
      expect(editor).not.toHaveTextContent("managedFields");
      expect(
        screen.getByText(/^Refreshes while the agent runs. Updated /)
      ).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: /JSON/ }));
      await waitFor(() =>
        expect(screen.getByTestId("code-editor")).toHaveTextContent(
          '"name": "run-1-stage-1"'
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
        await screen.findByText("The YAML could not be loaded.")
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
    });

    it("keeps the YAML under an error when a refresh fails", async () => {
      const consoleError = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      renderStage("1", "?tab=yaml");
      const editor = await screen.findByTestId("code-editor");
      await waitFor(() =>
        expect(editor).toHaveTextContent("name: run-1-stage-1")
      );
      stubAgenticError(server, "agentRunResources", 403);
      await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
      expect(
        await screen.findByText("The YAML could not be loaded.")
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
      expect(screen.getByTestId("code-editor")).toHaveTextContent(
        "name: run-1-stage-1"
      );
      consoleError.mockRestore();
    });

    it("shows the YAML and the log in a full height view, which they fill", async () => {
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      const { unmount } = renderStage("1", "?tab=yaml");
      // No pixel height: CSS sizes the view, and the editor fills it.
      const editor = await screen.findByTestId("code-editor");
      expect(editor).not.toHaveAttribute("data-height");
      expect(editor.closest(`.${codeEditorStyles.codeEditor}`)).toHaveClass(
        codeEditorStyles.modifiers.fullHeight
      );
      expect(editor.closest(`.${FULL_HEIGHT_FLOOR_CLASS}`)).not.toBeNull();
      unmount();
      stubAgentic(server, {
        agentRunLogs: ({ container }) => ({ [container]: { text: "one\n" } }),
      });
      renderStage("1", "?tab=logs");
      const region = await screen.findByRole("region", { name: "Agent log" });
      await waitFor(() => expect(region).toHaveClass(FULL_HEIGHT_FLOOR_CLASS));
      await waitFor(() => expect(fakeLogViewer.props?.height).toBe("100%"));
    });

    it("keeps the YAML's loading state at its own height", async () => {
      useRun(running);
      useAgentRuns([agentRunOf("1")]);
      // The agent runs read the resource first; the view's own read waits.
      let listed = false;
      let answer = () => {};
      stubAgentic(server, {
        agentRunResources: ({ name }) => {
          if (!listed) {
            listed = true;
            return resourceOf(name);
          }
          return new Promise((resolve) => {
            answer = () => resolve(resourceOf(name));
          });
        },
      });
      renderStage("1", "?tab=yaml");
      const loading = await screen.findByText("Loading YAML");
      expect(loading.closest(`.${FULL_HEIGHT_FLOOR_CLASS}`)).toBeNull();
      answer();
      const editor = await screen.findByTestId("code-editor");
      expect(editor.closest(`.${FULL_HEIGHT_FLOOR_CLASS}`)).not.toBeNull();
    });

    it("keeps the YAML tab of a pending stage with an empty state", async () => {
      useRun(running);
      renderStage("2", "?tab=yaml");
      expect(
        await screen.findByText("The YAML appears when this stage starts.")
      ).toBeInTheDocument();
      expect(screen.queryByTestId("code-editor")).toBeNull();
    });
  });
});
