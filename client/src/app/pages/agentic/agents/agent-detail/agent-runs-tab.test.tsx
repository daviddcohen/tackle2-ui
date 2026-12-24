import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { AgentTestRun, PlanRun, StageAgentRun, StageRun } from "@app/agentic";
import {
  AgenticFixtures,
  agenticError,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgentRunsTab, AgentRunsTabProps } from "./agent-runs-tab";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
// setupTests stubs useLocation; the table's URL state needs the real one.
jest.mock("react-router", () => jest.requireActual("react-router"));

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

const inventory = { id: 5, name: "Inventory Service" };

/** A plan run named `plan-{id}`, whose stages are `stageRuns`. */
const run = (
  id: string,
  stageRuns: StageRun[],
  status: PlanRun["status"] = "Running"
): PlanRun => ({
  name: `plan-${id}`,
  plan: { id: "1", name: "Plan" },
  application: inventory,
  status,
  targetBranch: "main",
  createdAt: "2026-11-10T10:00:00Z",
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
  // Its agent run is starting.
  run("2", [stage("1", "2", { status: "Pending" })]),
];

/** The agent run of plan-2's first stage, created and starting. */
const startingAgentRun: StageAgentRun = {
  name: "plan-2-1",
  runId: "plan-2",
  stageId: "1",
  application: inventory,
  phase: "Pending",
  containers: [],
};

const testRun: AgentTestRun = {
  id: "9002",
  agent: { id: "2", name: "Agent 2" },
  application: { id: 5, name: "Inventory Service" },
  task: "Apply the conversion patterns.",
  phase: "Failed",
  startedAt: "2026-09-19T09:30:00Z",
};

/** The tab reads the runs itself: serve them, then render it. */
const renderTab = ({
  runs = {
    planRuns,
    stageAgentRuns: [startingAgentRun],
    agentTestRuns: [testRun],
  },
  ...props
}: Partial<AgentRunsTabProps> & {
  runs?: Pick<AgenticFixtures, "planRuns" | "stageAgentRuns" | "agentTestRuns">;
} = {}) => {
  stubAgentic(server, runs);
  return render(
    <MemoryRouter>
      <AgentRunsTab
        agentId="2"
        canTestAgent
        onStartTest={jest.fn()}
        {...props}
      />
    </MemoryRouter>
  );
};

const rowsOf = (name: string) =>
  within(screen.getByRole("grid", { name })).getAllByRole("row").slice(1);

/** Each link of a row, with where it leads. */
const linksOf = (row: HTMLElement) =>
  within(row)
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);

const STAGE_RUNS = "Migration plan stages";

/** The plan run each row is of, in order. */
const runNames = () => rowsOf(STAGE_RUNS).map((row) => linksOf(row)[0][0]);

describe("AgentRunsTab", () => {
  it("lists one row for each agent run of this agent, with links to what it names", async () => {
    renderTab();
    await screen.findByRole("link", { name: "plan-1" });
    const rows = rowsOf(STAGE_RUNS);
    expect(rows).toHaveLength(2);
    // A stage whose agent run is starting waits: Pending, not started.
    expect(rows[0]).toHaveTextContent("plan-2");
    expect(rows[0]).toHaveTextContent("Pending");
    expect(rows[0]).toHaveTextContent("Not started");
    expect(rows[1]).toHaveTextContent("Succeeded");
    expect(rows[1]).toHaveTextContent("2026-11-01 10:00");
    expect(rows[1]).toHaveTextContent("52m");
    expect(linksOf(rows[1])).toEqual([
      ["plan-1", "/plan-runs/plan-1"],
      ["Inventory Service", "/applications/5"],
      ["Plan", "/migration-plans/1"],
      ["Stage 1", "/plan-runs/plan-1/stages/1"],
    ]);
  });

  it("lists no row for a stage its run has not reached", async () => {
    renderTab({
      runs: {
        planRuns: [
          run("1", [
            stage("1", "2", { status: "Running" }),
            stage("2", "2", { status: "Pending" }),
          ]),
          run("2", [stage("1", "2", { status: "Pending" })], "Failed"),
        ],
        agentTestRuns: [],
      },
    });
    await screen.findByRole("link", { name: "plan-1" });
    expect(runNames()).toEqual(["plan-1"]);
  });

  it("sorts by Status in the order of what needs attention", async () => {
    renderTab({
      runs: {
        planRuns: (["Succeeded", "Failed", "AwaitingApproval"] as const).map(
          (status, index) =>
            run(String(index + 1), [stage("1", "2", { status })], status)
        ),
        agentTestRuns: [],
      },
    });
    await screen.findByRole("link", { name: "plan-1" });
    await userEvent.click(
      within(screen.getByRole("grid", { name: STAGE_RUNS })).getByRole(
        "button",
        { name: "Status" }
      )
    );
    expect(runNames()).toEqual(["plan-3", "plan-2", "plan-1"]);
  });

  it("says why a stage or a test run failed, and why a test run waits", async () => {
    const user = userEvent.setup();
    renderTab({
      runs: {
        planRuns: [
          {
            ...run("1", [stage("1", "2", { status: "Failed" })], "Failed"),
            failureReason: "The build did not compile.",
          },
        ],
        agentTestRuns: [
          { ...testRun, failureReason: "The sandbox ran out of memory." },
          {
            ...testRun,
            id: "9003",
            phase: "Pending",
            waitingReason: 'Agent "agent-2" is not Ready',
          },
        ],
      },
    });
    expect(
      await screen.findByText('Agent "agent-2" is not Ready')
    ).toBeInTheDocument();
    for (const [table, reason] of [
      [STAGE_RUNS, "The build did not compile."],
      ["Test runs", "The sandbox ran out of memory."],
    ]) {
      await user.click(
        within(screen.getByRole("grid", { name: table })).getByRole("button", {
          name: "Failed",
        })
      );
      expect(await screen.findByText(reason)).toBeInTheDocument();
    }
  });

  it("lists the test runs with the skills each one added", async () => {
    renderTab({
      runs: {
        planRuns,
        agentTestRuns: [
          testRun,
          {
            ...testRun,
            id: "9003",
            startedAt: "2026-09-19T11:00:00Z",
            addedSkills: [{ id: "16", name: "Spring Boot 3 upgrade" }],
          },
        ],
      },
    });
    await screen.findByRole("link", { name: "9002" });
    const [latest, plain] = rowsOf("Test runs");
    expect(linksOf(latest)).toEqual([
      ["9003", "/agents/2/test-runs/9003"],
      ["Inventory Service", "/applications/5"],
      ["Spring Boot 3 upgrade", "/skills/16"],
    ]);
    expect(plain).toHaveTextContent("Apply the conversion patterns.");
    expect(plain).toHaveTextContent("None");
    expect(plain).toHaveTextContent("Failed");
    expect(plain).toHaveTextContent("2026-09-19 09:30");
  });

  it("says that nothing ran yet, and offers a test run to who may start one", async () => {
    const onStartTest = jest.fn();
    const runs = { planRuns: [], agentTestRuns: [] };
    const { unmount } = renderTab({ runs, onStartTest });
    expect(
      await screen.findByRole("heading", { name: "No plan runs yet" })
    ).toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole("button", { name: "Start test run" })
    );
    expect(onStartTest).toHaveBeenCalledTimes(1);
    unmount();
    renderTab({ runs, canTestAgent: false });
    expect(await screen.findByText("No test runs yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start test run" })).toBeNull();
  });

  it("says that the runs could not be read, not that there are none", async () => {
    renderTab({
      runs: { planRuns: agenticError(403), agentTestRuns: agenticError(403) },
    });
    await waitFor(() =>
      expect(screen.getAllByText("Unable to load data")).toHaveLength(2)
    );
    expect(screen.queryByText(/^No (plan|test) runs yet/)).toBeNull();
  });
});
