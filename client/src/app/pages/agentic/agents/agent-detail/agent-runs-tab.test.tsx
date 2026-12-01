import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import { AgentTestRun, PlanRun, StageRun } from "@app/agentic";
import {
  AgenticFixtures,
  agenticError,
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgentRunsTab, AgentRunsTabProps } from "./agent-runs-tab";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const stage = (
  stageId: string,
  agentId: string,
  extra: Partial<StageRun>
): StageRun => ({
  stageId,
  name: `Stage ${stageId}`,
  agent: { id: agentId, name: `Agent ${agentId}` },
  instructions: "",
  requiresApproval: false,
  order: Number(stageId),
  status: "Pending",
  ...extra,
});

const run = (id: string, stageRuns: StageRun[]): PlanRun => ({
  id,
  name: `Run #${id}: Plan`,
  planId: "1",
  planName: "Plan",
  applications: [],
  status: "Running",
  targetBranch: "main",
  startedAt: "2026-11-10T10:00:00Z",
  stageRuns,
});

const planRuns = [
  run("1", [
    stage("1", "2", {
      status: "Succeeded",
      startedAt: "2026-11-01T10:00:00Z",
      completedAt: "2026-11-01T10:52:00Z",
    }),
    stage("2", "9", { status: "Running" }),
  ]),
  run("2", [stage("1", "2", { status: "Pending" })]),
];

const testRun: AgentTestRun = {
  id: "9002",
  name: "Test run #2",
  agent: { id: "2", name: "Agent 2" },
  application: { id: 5, name: "Inventory Service" },
  task: "Apply the conversion patterns.",
  phase: "Failed",
  startedAt: "2026-09-19T09:30:00Z",
};

/** The tab reads the runs itself: serve them, then render it. */
const renderTab = ({
  runs = { planRuns, agentTestRuns: [testRun] },
  ...props
}: Partial<AgentRunsTabProps> & {
  runs?: Pick<AgenticFixtures, "planRuns" | "agentTestRuns">;
} = {}) => {
  stubAgentic(server, runs);
  return render(
    <MemoryRouter>
      <AgentRunsTab
        agentId="2"
        canTestAgent
        onStartTest={jest.fn()}
        linkCrumbs={[]}
        {...props}
      />
    </MemoryRouter>
  );
};

const rowsOf = (name: string) =>
  within(screen.getByRole("grid", { name })).getAllByRole("row").slice(1);

describe("AgentRunsTab", () => {
  it("lists this agent's stages, not-started first, with status and duration", async () => {
    renderTab();
    expect(
      await screen.findByRole("heading", { name: "Migration plan stages (2)" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Stages this agent runs in plan runs.")
    ).toBeInTheDocument();
    const rows = rowsOf("Migration plan stages");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Run #2: Plan");
    expect(rows[0]).toHaveTextContent("Pending");
    expect(rows[0]).toHaveTextContent("Not started");
    expect(rows[1]).toHaveTextContent("Run #1: Plan");
    expect(rows[1]).toHaveTextContent("Succeeded");
    expect(rows[1]).toHaveTextContent("2026-11-01 10:00");
    expect(rows[1]).toHaveTextContent("52m");
    expect(
      within(rows[1]).getByRole("link", { name: "Stage 1" })
    ).toHaveAttribute("href", "/plan-runs/1/stages/1");
  });

  it("leaves out Started and Duration when no stage of the list has a time", async () => {
    // The Hub's workflow runs carry no stage times: only the status.
    renderTab({
      runs: {
        planRuns: [
          run("1", [stage("1", "2", { status: "Failed" })]),
          run("2", [stage("1", "2", { status: "Pending" })]),
        ],
        agentTestRuns: [],
      },
    });
    await screen.findByRole("link", { name: "Run #1: Plan" });
    const table = screen.getByRole("grid", { name: "Migration plan stages" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent)
    ).toEqual(["Run", "Stage", "Status"]);
    expect(within(table).queryByText("Unavailable")).toBeNull();
    rowsOf("Migration plan stages").forEach((row) =>
      expect(within(row).getAllByRole("cell")).toHaveLength(3)
    );
  });

  it("lists the newest run first when no stage has a time, never-run stages last", async () => {
    // Sorting by the hidden Started column put every Pending stage on top,
    // a month-old run's never-run stage above the newest run.
    renderTab({
      runs: {
        planRuns: [
          {
            ...run("1", [
              stage("1", "2", { status: "Failed" }),
              stage("2", "2", { status: "Pending" }),
            ]),
            status: "Failed",
            startedAt: "2026-11-01T10:00:00Z",
          },
          {
            ...run("9", [stage("1", "2", { status: "Succeeded" })]),
            status: "Succeeded",
            startedAt: "2026-11-30T10:00:00Z",
          },
        ],
        agentTestRuns: [],
      },
    });
    await screen.findByRole("link", { name: "Run #9: Plan" });
    expect(
      rowsOf("Migration plan stages").map((row) =>
        within(row)
          .getAllByRole("cell")
          .map((cell) => cell.textContent)
      )
    ).toEqual([
      ["Run #9: Plan", "Stage 1", "Succeeded"],
      ["Run #1: Plan", "Stage 1", "Failed"],
      ["Run #1: Plan", "Stage 2", "Not run"],
    ]);
  });

  it("sorts a stage its ended run never started below the timed ones", async () => {
    renderTab({
      runs: {
        planRuns: [
          {
            ...run("1", [
              stage("1", "2", {
                status: "Failed",
                startedAt: "2026-11-01T10:00:00Z",
                completedAt: "2026-11-01T10:05:00Z",
              }),
              stage("2", "2", { status: "Pending" }),
            ]),
            status: "Failed",
          },
        ],
        agentTestRuns: [],
      },
    });
    await screen.findAllByRole("link", { name: "Run #1: Plan" });
    const rows = rowsOf("Migration plan stages");
    expect(rows[0]).toHaveTextContent("Failed");
    expect(rows[1]).toHaveTextContent("Not run");
  });

  it("says Not run for a stage its ended run never started, Pending while the run goes on", async () => {
    renderTab({
      runs: {
        planRuns: [
          {
            ...run("1", [stage("1", "2", { status: "Pending" })]),
            status: "Failed",
          },
          run("2", [stage("1", "2", { status: "Pending" })]),
        ],
        agentTestRuns: [],
      },
    });
    const ended = (
      await screen.findByRole("link", { name: "Run #1: Plan" })
    ).closest("tr") as HTMLElement;
    expect(ended).toHaveTextContent("Not run");
    expect(ended).not.toHaveTextContent("Pending");
    const running = screen
      .getByRole("link", { name: "Run #2: Plan" })
      .closest("tr") as HTMLElement;
    expect(running).toHaveTextContent("Pending");
  });

  it("lists the test runs without a type column", async () => {
    renderTab();
    expect(
      await screen.findByRole("heading", { name: "Test runs (1)" })
    ).toBeInTheDocument();
    const [row] = rowsOf("Test runs");
    expect(
      within(row).getByRole("link", { name: "Inventory Service" })
    ).toHaveAttribute("href", "/applications/5");
    expect(row).toHaveTextContent("Failed");
    // The run's name opens it; its start is plain text.
    expect(
      within(row).getByRole("link", { name: "Test run #2" })
    ).toHaveAttribute("href", "/agents/2/test-runs/9002");
    expect(row).toHaveTextContent("2026-09-19 09:30");
    expect(
      within(row).queryByRole("link", { name: "2026-09-19 09:30" })
    ).toBeNull();
    expect(screen.queryByText("Type")).toBeNull();
  });

  it("shows Unavailable for a test run that names no application, Not started for one that never started", async () => {
    // A run that failed before its pod (InvalidGateway) has no start time.
    const {
      application: _application,
      startedAt: _startedAt,
      ...bare
    } = testRun;
    renderTab({ runs: { planRuns, agentTestRuns: [bare] } });
    await screen.findByRole("heading", { name: "Test runs (1)" });
    const [row] = rowsOf("Test runs");
    expect(within(row).getAllByRole("link")).toHaveLength(1);
    expect(within(row).getAllByText("Unavailable")).toHaveLength(1);
    expect(within(row).getByText("Not started")).toBeInTheDocument();
  });

  it("says why a test run waits to start, under its status", async () => {
    const reason = 'Agent "agent-2" is not Ready';
    renderTab({
      runs: {
        planRuns,
        agentTestRuns: [
          { ...testRun, phase: "Pending", waitingReason: reason },
        ],
      },
    });
    await screen.findByRole("heading", { name: "Test runs (1)" });
    const [row] = rowsOf("Test runs");
    expect(within(row).getByText("Pending")).toBeInTheDocument();
    expect(within(row).getByText(reason)).toBeInTheDocument();
  });

  it("shows the skills each test run added, None when it added none", async () => {
    const user = userEvent.setup();
    const withSkills: AgentTestRun = {
      ...testRun,
      id: "9003",
      name: "Test run #3",
      startedAt: "2026-09-19T11:00:00Z",
      addedSkills: [
        { id: "16", name: "Spring Boot 3 upgrade" },
        { id: "4", name: "Quarkus best practices" },
        { id: "5", name: "Corporate coding standards" },
      ],
    };
    renderTab({ runs: { planRuns, agentTestRuns: [testRun, withSkills] } });
    await screen.findByRole("heading", { name: "Test runs (2)" });
    const grid = screen.getByRole("grid", { name: "Test runs" });
    expect(
      within(grid)
        .getAllByRole("columnheader")
        .map((header) => header.textContent)
    ).toEqual([
      "Run",
      "Application",
      "Task",
      "Added skills",
      "Status",
      "Started",
    ]);

    const [latest, plain] = rowsOf("Test runs");
    expect(plain).toHaveTextContent("None");
    const skills = within(latest).getByRole("list", {
      name: "Skills added to the test run on Inventory Service started 2026-09-19 11:00",
    });
    expect(
      within(skills).getByRole("link", { name: "Spring Boot 3 upgrade" })
    ).toHaveAttribute("href", "/skills/16");
    expect(
      within(skills).queryByRole("link", {
        name: "Corporate coding standards",
      })
    ).toBeNull();
    await user.click(within(skills).getByRole("button", { name: "1 more" }));
    expect(
      within(skills).getByRole("link", { name: "Corporate coding standards" })
    ).toHaveAttribute("href", "/skills/5");
  });

  it("pages a section only when it has more than 10 rows", async () => {
    const manyStages = Array.from({ length: 11 }, (_, index) =>
      run(String(index + 1), [stage("1", "2", { status: "Pending" })])
    );
    const tenTestRuns = Array.from({ length: 10 }, (_, index) => ({
      ...testRun,
      id: String(9100 + index),
    }));
    renderTab({ runs: { planRuns: manyStages, agentTestRuns: tenTestRuns } });
    expect(
      await screen.findByRole("heading", { name: "Migration plan stages (11)" })
    ).toBeInTheDocument();
    await screen.findByRole("heading", { name: "Test runs (10)" });
    expect(rowsOf("Migration plan stages")).toHaveLength(10);
    expect(rowsOf("Test runs")).toHaveLength(10);
    const [nextPage] = screen.getAllByRole("button", {
      name: "Go to next page",
    });
    expect(
      screen.getAllByRole("button", { name: "Go to next page" })
    ).toHaveLength(1);
    await userEvent.click(nextPage);
    expect(rowsOf("Migration plan stages")).toHaveLength(1);
  });

  it("offers to start a test run only with the agent run scope", async () => {
    const onStartTest = jest.fn();
    const noRuns = { planRuns: [], agentTestRuns: [] };
    const { unmount } = renderTab({ runs: noRuns, onStartTest });
    expect(
      await screen.findByText("This agent has not run in a plan run yet.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Migration plan stages" })
    ).toBeInTheDocument();
    expect(await screen.findByText(/^No test runs yet\./)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Start a test run" })
    );
    expect(onStartTest).toHaveBeenCalledTimes(1);
    unmount();
    renderTab({ runs: noRuns, canTestAgent: false });
    expect(await screen.findByText("No test runs yet.")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Start a test run" })
    ).toBeNull();
  });

  it("never shows an empty section while the runs load or after they fail", async () => {
    stubAgenticPending(server, "planRuns");
    renderTab({ runs: { agentTestRuns: agenticError(403) } });
    expect(
      await within(screen.getByRole("grid", { name: "Test runs" })).findByText(
        "Unable to load data"
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText("This agent has not run in a plan run yet.")
    ).toBeNull();
    expect(screen.queryByText(/^No test runs yet/)).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Migration plan stages" })
    ).toBeInTheDocument();
  });

  it("has no Added skills column where a test run cannot take them", async () => {
    withCapabilities({ agentTestRunAddedSkills: false });
    renderTab();
    await screen.findByRole("heading", { name: "Test runs (1)" });
    expect(
      screen.getByText(
        "Each test runs this agent once on one application, with its own skills, and pushes its commits to the target branch you choose for the test."
      )
    ).toBeInTheDocument();
    const grid = screen.getByRole("grid", { name: "Test runs" });
    expect(
      within(grid)
        .getAllByRole("columnheader")
        .map((header) => header.textContent)
    ).toEqual(["Run", "Application", "Task", "Status", "Started"]);
    const [row] = rowsOf("Test runs");
    expect(within(row).getAllByRole("cell")).toHaveLength(5);
  });

  it("spans a failed read across the test run columns it shows", async () => {
    withCapabilities({ agentTestRunAddedSkills: false });
    renderTab({ runs: { planRuns, agentTestRuns: agenticError(403) } });
    const grid = screen.getByRole("grid", { name: "Test runs" });
    await within(grid).findByText("Unable to load data");
    expect(within(grid).getByRole("cell")).toHaveAttribute(
      "colspan",
      String(within(grid).getAllByRole("columnheader").length)
    );
  });
});
