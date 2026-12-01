import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { AgentTestRun } from "@app/agentic";
import { agenticKeys } from "@app/queries/agentic";
import {
  agenticError,
  recordedUpdate,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import TestRunDetail from "./test-run-detail";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
// react-markdown is ESM only; the transcript passes it messages verbatim.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="markdown">{children}</div>
  ),
}));

const testRun = (overrides: Partial<AgentTestRun> = {}): AgentTestRun => ({
  id: "9003",
  name: "Test run #3",
  agent: { id: "2", name: "Code Migrator" },
  application: { id: 5, name: "Inventory Service" },
  task: "Apply the conversion patterns to the service layer.",
  phase: "Succeeded",
  startedAt: "2026-09-19T11:00:00Z",
  addedSkills: [{ id: "4", name: "Quarkus best practices" }],
  ...overrides,
});

/** Refreshes held by a test, answered after it. */
const heldRefreshes: (() => void)[] = [];
afterEach(() => heldRefreshes.splice(0).forEach((answer) => answer()));

/** The agent's test runs, or a failure (403: not retried). */
const useTestRuns = (runs: AgentTestRun[] | "error") =>
  stubAgentic(server, {
    agentTestRuns: runs === "error" ? agenticError(403) : runs,
  });

/**
 * A complete transcript of each AgentRun (one recorded update), recording
 * which names were read.
 */
const transcriptNames: string[] = [];
const useTranscript = (agentMessage: string) =>
  stubAgentic(server, {
    agentRunTranscripts: ({ name }) => {
      transcriptNames.push(name);
      return {
        status: "complete",
        lines: [
          recordedUpdate(
            {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: agentMessage },
            },
            "2026-09-19T11:01:00Z"
          ),
        ],
      };
    },
  });

const renderPage = (runId = "9003", search = "", queryClient?: QueryClient) => {
  const page = (
    <MemoryRouter initialEntries={[`/agents/2/test-runs/${runId}${search}`]}>
      <Routes>
        <Route
          path={DevPaths.agentTestRunDetails}
          element={<TestRunDetail />}
        />
      </Routes>
    </MemoryRouter>
  );
  return render(
    queryClient ? (
      <QueryClientProvider client={queryClient}>{page}</QueryClientProvider>
    ) : (
      page
    )
  );
};

/** A client whose cached test runs list predates the runs started since. */
const clientWithCachedRuns = (runs: AgentTestRun[]) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, cacheTime: 1000 } },
  });
  queryClient.setQueryData(
    agenticKeys.list("agentTestRuns", { agentId: "2" }),
    runs
  );
  return queryClient;
};

describe("TestRunDetail", () => {
  beforeEach(() => {
    transcriptNames.length = 0;
  });

  it("shows the run by its name, its status and what it ran on, in one view", async () => {
    useTestRuns([testRun()]);
    renderPage();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Test run #3" })
    ).toBeInTheDocument();
    const trail = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(trail).getByRole("link", { name: "Agents" })).toHaveAttribute(
      "href",
      "/agents"
    );
    expect(
      within(trail).getByRole("link", { name: "Code Migrator" })
    ).toHaveAttribute("href", "/agents/2?tab=runs");
    expect(
      screen.getByRole("link", { name: "Inventory Service" })
    ).toHaveAttribute("href", "/applications/5");
    expect(
      screen.getByText("Apply the conversion patterns to the service layer.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Quarkus best practices" })
    ).toHaveAttribute("href", "/skills/4");
    expect(within(trail).getByText("Test run #3")).toBeInTheDocument();
    expect(screen.getByText("Succeeded")).toBeInTheDocument();
    expect(screen.getByText(/^Started /)).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("says why a failed run failed, above the facts, and names the branch it pushes to", async () => {
    useTestRuns([
      testRun({
        phase: "Failed",
        targetBranch: "konveyor/migration-1796041261",
        failureReason: "config: required env var TARGET_BRANCH is not set",
      }),
    ]);
    renderPage();
    const alert = await screen.findByRole("heading", {
      level: 2,
      name: /Test run failed/,
    });
    expect(
      screen.getByText("config: required env var TARGET_BRANCH is not set")
    ).toBeInTheDocument();
    const branch = screen.getByText("konveyor/migration-1796041261");
    expect(screen.getByText("Target branch")).toBeInTheDocument();
    expect(
      alert.compareDocumentPosition(branch) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("has no failure notice or branch for a run that reports neither", async () => {
    useTestRuns([testRun({ phase: "Failed" })]);
    renderPage();
    expect(await screen.findByText("Failed")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /Test run failed/ })
    ).toBeNull();
    expect(screen.queryByText("Target branch")).toBeNull();
  });

  it("shows the verdict on the tree it pushed, and none before the run ends", async () => {
    useTestRuns([
      testRun({
        verification: {
          result: "passed",
          commit: "4f2a9c1e7b3d5a6f8e9d0c1b2a3f4e5d6c7b8a9f",
        },
      }),
      testRun({ id: "9004", name: "Test run #4", phase: "Running" }),
    ]);
    const { unmount } = renderPage();
    await screen.findByRole("heading", { level: 1, name: "Test run #3" });
    const term = screen
      .getAllByRole("term")
      .find((candidate) => candidate.textContent?.trim() === "Verification");
    expect(term?.nextElementSibling).toHaveTextContent(
      "PassedOn commit 4f2a9c1e7b3d"
    );
    expect(
      screen.getByRole("button", {
        name: "More information about verification",
      })
    ).toBeInTheDocument();
    unmount();

    renderPage("9004");
    await screen.findByRole("heading", { level: 1, name: "Test run #4" });
    expect(screen.queryByText("Verification")).toBeNull();
  });

  it("says None for a test run that added no skills", async () => {
    useTestRuns([testRun({ addedSkills: undefined })]);
    renderPage();
    expect(await screen.findByText("None")).toBeInTheDocument();
  });

  it("reads the transcript of the AgentRun named by the test run id", async () => {
    useTestRuns([testRun()]);
    useTranscript("Test run finished.");
    renderPage();
    // No tab to open: the transcript is under the facts.
    expect(await screen.findByText("Test run finished.")).toBeInTheDocument();
    expect(transcriptNames).toContain("9003");
  });

  it("waits for a test run that has not started", async () => {
    useTestRuns([testRun({ phase: "Pending" })]);
    renderPage();
    expect(
      await screen.findByText(
        "The transcript appears when this test run starts."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Started /)).toBeNull();
    expect(transcriptNames).toEqual([]);
  });

  it("says why a test run waits to start", async () => {
    useTestRuns([
      testRun({
        phase: "Pending",
        waitingReason: 'Agent "code-migrator" is not Ready',
      }),
    ]);
    renderPage();
    expect(
      await screen.findByText(
        'Waiting to start: Agent "code-migrator" is not Ready'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Started /)).toBeNull();
  });

  it("says a missing test run was not found, with the way back to the test runs", async () => {
    useTestRuns([testRun()]);
    renderPage("9999");
    expect(
      await screen.findByRole("heading", { name: "Test run not found" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Go to test runs" })
    ).toBeInTheDocument();
  });

  it("waits for the list to refetch when the cached list does not have the run yet", async () => {
    useTestRuns([testRun(), testRun({ id: "9004", name: "Test run #4" })]);
    renderPage("9004", "", clientWithCachedRuns([testRun()]));
    expect(screen.queryByText("Test run not found")).toBeNull();
    expect(screen.getByText("Loading")).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Test run #4" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Test run not found")).toBeNull();
  });

  it("says not found once the refetch does not have the run either", async () => {
    useTestRuns([testRun()]);
    renderPage("9004", "", clientWithCachedRuns([testRun()]));
    expect(screen.queryByText("Test run not found")).toBeNull();
    expect(
      await screen.findByRole("heading", { name: "Test run not found" })
    ).toBeInTheDocument();
  });

  it("keeps saying not found while the list refreshes later", async () => {
    useTestRuns([testRun()]);
    const queryClient = clientWithCachedRuns([testRun()]);
    renderPage("9004", "", queryClient);
    expect(
      await screen.findByRole("heading", { name: "Test run not found" })
    ).toBeInTheDocument();
    // A slow refresh, seen once the server has it and while it is still on
    // its way (it is answered after the test).
    let refreshes = 0;
    stubAgentic(server, {
      agentTestRuns: async () => {
        refreshes += 1;
        await new Promise<void>((resolve) => heldRefreshes.push(resolve));
        return [testRun()];
      },
    });
    act(() => {
      void queryClient.invalidateQueries();
    });
    await waitFor(() => expect(refreshes).toBeGreaterThan(0));
    expect(queryClient.isFetching()).toBeGreaterThan(0);
    expect(screen.queryByText("Loading")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Test run not found" })
    ).toBeInTheDocument();
  });

  it("shows the error state when the test runs cannot be read", async () => {
    useTestRuns("error");
    renderPage();
    expect(
      await screen.findByRole("heading", { name: "Unable to load data" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
    expect(screen.queryByText("Test run not found")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("ends with the facts on a server without a transcript source", async () => {
    withCapabilities({ agentRunTranscript: false });
    useTestRuns([testRun()]);
    useTranscript("Test run finished.");
    renderPage();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Test run #3" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Apply the conversion patterns to the service layer.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Test run finished.")).toBeNull();
    expect(transcriptNames).toEqual([]);
  });

  it("leaves Added skills out on a server without run-level skills", async () => {
    withCapabilities({ agentTestRunAddedSkills: false });
    useTestRuns([testRun()]);
    renderPage();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Test run #3" })
    ).toBeInTheDocument();
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual(
      ["Application", "Task"]
    );
    expect(
      screen.queryByRole("link", { name: "Quarkus best practices" })
    ).toBeNull();
  });
});

describe("TestRunDetail through a Hub outage", () => {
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

  it("keeps the run it read, says it could not be refreshed, and catches up once the Hub answers", async () => {
    withCapabilities({ agentRunTranscript: false });
    // The query logs its failures.
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    let hub: "running" | "down" | "finished" = "running";
    stubAgentic(server, {
      agentTestRuns: () =>
        hub === "down"
          ? agenticError(503, "The Hub is restarting.")
          : [testRun({ phase: hub === "running" ? "Running" : "Succeeded" })],
    });
    renderPage();
    const header = (
      await screen.findByRole("heading", { level: 1, name: "Test run #3" })
    ).closest(".pf-v6-c-page__main-section") as HTMLElement;
    expect(within(header).getByText("Running")).toBeInTheDocument();

    hub = "down";
    await advance(7000);
    expect(
      await screen.findByRole("heading", {
        name: /The information shown could not be refreshed/,
      })
    ).toBeInTheDocument();
    expect(screen.getByText("The Hub is restarting.")).toBeInTheDocument();
    // What was read stays.
    expect(within(header).getByText("Running")).toBeInTheDocument();
    expect(
      screen.getByText("Apply the conversion patterns to the service layer.")
    ).toBeInTheDocument();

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
    expect(within(header).getByText("Succeeded")).toBeInTheDocument();
    consoleError.mockRestore();
  });
});
