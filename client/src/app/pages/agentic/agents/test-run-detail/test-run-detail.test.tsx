import { MemoryRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import { AgentTestRun } from "@app/agentic";
import {
  AgenticError,
  agenticError,
  recordedUpdate,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { render, screen } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import TestRunDetail from "./test-run-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
// react-markdown is ESM only; the transcript passes it messages verbatim.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="markdown">{children}</div>
  ),
}));

const testRun = (overrides: Partial<AgentTestRun> = {}): AgentTestRun => ({
  id: "9003",
  agent: { id: "2", name: "Code Migrator" },
  application: { id: 5, name: "Inventory Service" },
  task: "Apply the conversion patterns to the service layer.",
  phase: "Succeeded",
  startedAt: "2026-09-19T11:00:00Z",
  addedSkills: [{ id: "4", name: "Quarkus best practices" }],
  ...overrides,
});

const renderPage = (runs: AgentTestRun[] | AgenticError) => {
  stubAgentic(server, { agentTestRuns: runs });
  return render(
    <MemoryRouter initialEntries={["/agents/2/test-runs/9003"]}>
      <Routes>
        <Route
          path={DevPaths.agentTestRunDetails}
          element={<TestRunDetail />}
        />
      </Routes>
    </MemoryRouter>
  );
};

describe("TestRunDetail", () => {
  it("shows the run, its status, what it ran on and its transcript", async () => {
    stubAgentic(server, {
      agentRunTranscripts: ({ name }) => ({
        status: "complete",
        lines: [
          recordedUpdate(
            {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: `Finished ${name}.` },
            },
            "2026-09-19T11:01:00Z"
          ),
        ],
      }),
      models: [],
    });
    renderPage([testRun({ modelId: "deleted-model" })]);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Test run 9003" })
    ).toBeInTheDocument();
    for (const [name, href] of [
      ["Agents", "/agents"],
      ["Code Migrator", "/agents/2?tab=runs"],
      ["Inventory Service", "/applications/5"],
      ["Quarkus best practices", "/skills/4"],
    ]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
    }
    expect(
      screen.getByText("Apply the conversion patterns to the service layer.")
    ).toBeInTheDocument();
    expect(screen.getByText("Succeeded")).toBeInTheDocument();
    expect(await screen.findByText("deleted-model")).toBeInTheDocument();
    expect(await screen.findByText("Finished 9003.")).toBeInTheDocument();
  });

  it("says why the run failed, the branch, and where credentials are set", async () => {
    const reason =
      "git write access: no write access to https://github.com/konveyor/app for branch main: the application has no source credential (attach a Source Control credential with push access to the application in the Hub)";
    renderPage([
      testRun({
        phase: "Failed",
        targetBranch: "konveyor/migration-1796041261",
        failureReason: reason,
      }),
    ]);
    expect(
      await screen.findByRole("heading", { name: /Test run failed/ })
    ).toBeInTheDocument();
    expect(screen.getByText(reason, { exact: false })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Administration > Credentials" })
    ).toHaveAttribute("href", "/identities");
    expect(
      screen.getByText("konveyor/migration-1796041261")
    ).toBeInTheDocument();
  });

  it("shows the verdict on its commit, and what it left on its branch", async () => {
    renderPage([
      testRun({
        verification: {
          result: "passed",
          commit: "4f2a9c1e7b3d5a6f8e9d0c1b2a3f4e5d6c7b8a9f",
        },
        push: { status: "noChanges", branch: "main", commits: 0 },
      }),
    ]);
    await screen.findByRole("heading", { level: 1, name: "Test run 9003" });
    const factOf = (name: string) =>
      screen
        .getAllByRole("term")
        .find((term) => term.textContent?.trim() === name)?.nextElementSibling;
    expect(factOf("Verification")).toHaveTextContent(
      "PassedOn commit 4f2a9c1e7b3d"
    );
    expect(factOf("Push")).toHaveTextContent("No changesOn branch main");
  });

  it("says why a test run waits to start, cut short to one line", async () => {
    renderPage([
      testRun({
        phase: "Pending",
        waitingReason: 'Agent "code-migrator" is not Ready',
      }),
    ]);
    expect(
      await screen.findByText(
        'Waiting to start: Agent "code-migrator" is not Ready'
      )
    ).toHaveClass("pf-v6-c-truncate__start");
  });

  it("says that the run was not found, with the way back", async () => {
    renderPage([testRun({ id: "9004" })]);
    expect(
      await screen.findByRole("heading", { name: "Test run not found" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Back to test runs" })
    ).toBeInTheDocument();
  });

  it("says that the run could not be read, not that it is missing", async () => {
    // 403: not retried.
    renderPage(agenticError(403));
    expect(
      await screen.findByRole("heading", { name: "Unable to load data" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Test run not found")).toBeNull();
  });
});
