import { AgentRunPush } from "@app/agentic";
import { withCapabilities } from "@app/test-config/capabilities";
import { screen, waitFor, within } from "@app/test-config/test-utils";

import {
  RUN_NAME,
  agentRunOf,
  awaiting,
  fact,
  renderStage,
  resetTranscript,
  restoreScrollIntoView,
  run,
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
  it("has the stage facts and the facts of its agent run", async () => {
    useRun(awaiting);
    useAgentRuns([agentRunOf("1", { phase: "Succeeded" })]);
    renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Pod")).toHaveTextContent(`${RUN_NAME}-stage-1-x7k2p`);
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
    expect(fact("Context window")).toHaveTextContent(
      "121K of 200K tokens (60%)"
    );
  });

  it("says Not reported for usage the run does not report", async () => {
    useRun(awaiting);
    useAgentRuns([
      agentRunOf("1", { podName: undefined, usage: { inputTokens: 900 } }),
    ]);
    renderStage("1");
    await screen.findByText("900 input");
    for (const term of ["Model ID", "Turns", "Cost", "Pod", "Context window"]) {
      expect(fact(term)).toHaveTextContent("Not reported");
    }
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
          // The server may report a passed gate without `approvedAt`.
          stage(2, "Migrate", "Succeeded", finished),
        ],
        "Succeeded"
      )
    );
    const { unmount } = renderStage("1");
    await screen.findByRole("heading", { level: 1 });
    expect(fact("Approval")).toHaveTextContent(/^Approved 2026-11-10 10:20/);
    unmount();

    renderStage("2");
    await screen.findByRole("heading", { level: 1, name: "Migrate" });
    expect(fact("Approval")).toHaveTextContent("No approval recorded");
  });

  it("lists its commits, each linked to its web address", async () => {
    useRun(awaiting);
    renderStage("1");
    const commits = await screen.findByRole("grid", { name: "Commits" });
    expect(within(commits).getByText("007a69cafe")).toBeInTheDocument();
    expect(
      within(commits).getByRole("link", { name: /b2c3d4e5f6a1/ })
    ).toHaveAttribute("href", "https://git.example.com/commit/b2c3d4e5f6a1");
  });

  it("says Unavailable on the Skills tab when the run does not report its skills", async () => {
    useRun(awaiting);
    renderStage("1", "?tab=skills");
    const panel = await screen.findByRole("tabpanel", { name: "Skills" });
    await waitFor(() => expect(panel).toHaveTextContent(/^Unavailable$/));
  });

  it("shows the verdict on the tree an ended agent run pushed", async () => {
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
  });

  const BASE = "9f1c2d3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e";
  const COMMIT = "4f2a9c1e7b3d5a6f8e9d0c1b2a3f4e5d6c7b8a9f";
  it.each<[string, AgentRunPush, string]>([
    [
      "pushed commits",
      {
        status: "pushed",
        branch: "konveyor/quarkus",
        base: BASE,
        commit: COMMIT,
        commits: 7,
      },
      "PushedOn branch konveyor/quarkus: 7 commits, 9f1c2d3a4b5c to 4f2a9c1e7b3d",
    ],
    [
      "a failed push",
      {
        status: "failed",
        branch: "main",
        base: BASE,
        reason: "push main: non-fast-forward update",
      },
      // The stage's failure alert says the error.
      "FailedOn branch main",
    ],
  ])(
    "shows what the agent run left on its branch: %s",
    async (_, push, text) => {
      // Without `runResults` there is no table of commits.
      withCapabilities({ runResults: false });
      useRun(awaiting);
      useAgentRuns([agentRunOf("1", { phase: "Succeeded", push })]);
      renderStage("1");
      const value = await waitFor(() => fact("Push"));
      expect(value.textContent).toBe(text);
    }
  );
});
