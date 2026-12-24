import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { BrowserRouter, Link, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import { PlanRun, StartPlanRunsRequest } from "@app/agentic";
import { Notifications } from "@app/components/Notifications";
import { NotificationsProvider } from "@app/components/NotificationsContext";
import PlanRunsPage from "@app/pages/agentic/plan-runs/plan-runs";
import { useFetchPlanRuns } from "@app/queries/agentic";
import {
  agenticError,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import {
  planRunLinkName,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { migrator, plan, planRef } from "./run-migration-plan-modal.helpers";
import { NotStartedResult, useStartMigrations } from "./use-start-migrations";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const startId = "20261209-100000-ab12";
const request: StartPlanRunsRequest = {
  startId,
  runs: [1, 2].map((applicationId) => ({
    applicationId,
    planId: plan.id,
    targetBranch: "konveyor/x",
  })),
};
const run = (applicationId: number, startLabel?: string): PlanRun => ({
  name: `run-${applicationId}`,
  plan: planRef,
  application: { id: applicationId, name: `App ${applicationId}` },
  status: "Pending",
  targetBranch: "konveyor/x",
  createdAt: "2026-12-09T10:00:00Z",
  stageRuns: [],
  startLabel,
});

/** The dialog's part: it reads the runs, starts two, says what did not. */
const StartPage: React.FC = () => {
  const { planRuns } = useFetchPlanRuns();
  const { startMigrations } = useStartMigrations();
  const [result, setResult] = React.useState<NotStartedResult>();
  return (
    <>
      <p>{`${planRuns.length} runs`}</p>
      <button onClick={() => startMigrations(request, setResult, [planRef])}>
        Start
      </button>
      <Link to="/elsewhere">Leave</Link>
      {result?.notStarted.map(({ applicationId, reason }) => (
        <p key={applicationId}>{`App ${applicationId}: ${reason}`}</p>
      ))}
    </>
  );
};

/**
 * Starts two runs. The Hub answers once `answer` is called: `refused` with
 * its reason, `unanswered` by a gateway, the others with their run, which the
 * runs list holds from then on.
 */
const startTwo = async ({
  refused,
  unanswered,
}: { refused?: number; unanswered?: number } = {}) => {
  let answer = () => {};
  const isAnswered = new Promise<void>((resolve) => (answer = resolve));
  const runs = [run(3)];
  stubAgentic(server, {
    plans: [plan],
    agents: [migrator],
    planRuns: () => [...runs],
  });
  const starts = recordAgenticWrites(server, "applicationMigrations", {
    start: async ({ applicationId, startLabel }) => {
      await isAnswered;
      if (applicationId === refused) return agenticError(500, "quota exceeded");
      if (applicationId === unanswered) {
        return agenticError(504, "upstream timed out");
      }
      runs.push(run(applicationId, startLabel));
      return { name: `run-${applicationId}` };
    },
  }).start;
  window.history.replaceState(null, "", "/");
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NotificationsProvider>
        <BrowserRouter>
          <Notifications />
          <Routes>
            <Route path="/" element={<StartPage />} />
            <Route path="/elsewhere" element={<h1>Elsewhere</h1>} />
            <Route path={DevPaths.planRuns} element={<PlanRunsPage />} />
          </Routes>
        </BrowserRouter>
      </NotificationsProvider>
    </QueryClientProvider>
  );
  await screen.findByText("1 runs");
  await userEvent.click(screen.getByRole("button", { name: "Start" }));
  await waitFor(() => expect(starts).toHaveLength(2));
  return answer;
};

const leave = async () => {
  await userEvent.click(screen.getByRole("link", { name: "Leave" }));
  await screen.findByRole("heading", { name: "Elsewhere" });
};
const startedRunsLink = () =>
  screen.queryByRole("link", { name: "View started runs" });

describe("useStartMigrations", () => {
  it("lands on the plan runs list, the started runs listed from the first render", async () => {
    const answer = await startTwo();
    answer();
    const table = await screen.findByRole("grid", { name: "Plan runs" });
    for (const name of ["run-1", "run-2"]) {
      expect(
        within(table).getByRole("link", { name: planRunLinkName(name) })
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole("heading", { level: 1, name: "Plan runs" })
    ).toHaveFocus();
    expect(
      screen.getByText("2 runs of Java EE to Quarkus started")
    ).toBeVisible();
    expect(startedRunsLink()).toBeNull();
  });

  it("says what did not start once the runs are read again", async () => {
    const answer = await startTwo({ refused: 2 });
    answer();
    await screen.findByText("App 2: quota exceeded");
    expect(screen.getByText("2 runs")).toBeInTheDocument();
    expect(screen.queryByText("1 application was not started")).toBeNull();
  });

  it("stays where the user went, with a toast that links to the runs", async () => {
    const answer = await startTwo();
    await leave();
    answer();
    await screen.findByText("2 runs of Java EE to Quarkus started");
    expect(
      screen.getByRole("heading", { name: "Elsewhere" })
    ).toBeInTheDocument();
    const link = startedRunsLink() as HTMLElement;
    expect(link).toHaveAttribute("href", DevPaths.planRuns);
    await userEvent.click(link);
    await screen.findByRole("link", { name: planRunLinkName("run-1") });
  });

  it.each([
    {
      hub: { refused: 2 },
      title: "1 application was not started",
      why: /quota/,
    },
    // A run may exist: the toast says to check for it. (The start's own
    // translator gives the key in tests.)
    {
      hub: { refused: 1, unanswered: 2 },
      title: "2 applications were not started",
      why: /startOutcomeUnknown/,
    },
  ])("says in a toast elsewhere: $title, and why", async (row) => {
    const answer = await startTwo(row.hub);
    await leave();
    answer();
    await screen.findByText(row.title);
    expect(screen.getByText(row.why)).toBeInTheDocument();
    expect(startedRunsLink()).toBeInTheDocument();
  });
});
