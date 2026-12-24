import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { ApplicationMigrationView, PlanRun } from "@app/agentic";
import {
  AgenticFixtures,
  agenticError,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import {
  act,
  planRunLinkName,
  render,
  screen,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { PlanRunsTab } from "./plan-runs-tab";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

// The dialog has its own tests. Without the scope to run plans its hook
// gives no `open`, like the real one.
const mockDialog: { open?: jest.Mock; modal: React.ReactNode } = {
  modal: null,
};
jest.mock(
  "@app/pages/agentic/components/run-migration-plan/run-migration-plan-dialog",
  () => ({ useRunMigrationPlanDialog: () => mockDialog })
);

const run = (name: string, applicationId: number): PlanRun => ({
  name,
  plan: { id: "java-ee-to-quarkus", name: "Java EE to Quarkus" },
  application: { id: applicationId, name: `Application ${applicationId}` },
  status: "Succeeded",
  targetBranch: "konveyor/migration-1765188000",
  createdAt: "2026-11-10T10:05:00Z",
  stageRuns: [],
});

const ready: ApplicationMigrationView = {
  configured: true,
  intervention: "none",
  stages: [],
  preflight: "ready",
};

const renderTab = (fixtures: AgenticFixtures) => {
  stubAgentic(server, { applicationMigrations: { 1: ready }, ...fixtures });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PlanRunsTab
          applicationId={1}
          applicationName="Customer Management"
          application={{
            repository: { url: "https://github.com/konveyor/example.git" },
            identities: [{ role: "source" }],
          }}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return queryClient;
};

const runLink = (name: string) => ({ name: planRunLinkName(name) });

beforeEach(() => {
  mockDialog.open = jest.fn();
  mockDialog.modal = null;
});

describe("PlanRunsTab", () => {
  it("lists only this application's runs, each a link to its page", async () => {
    renderTab({ planRuns: [run("quarkus-x7k2p", 1), run("quarkus-b9m4q", 2)] });
    expect(
      await screen.findByRole("link", runLink("quarkus-x7k2p"))
    ).toHaveAttribute("href", "/plan-runs/quarkus-x7k2p");
    expect(screen.queryByRole("link", runLink("quarkus-b9m4q"))).toBeNull();
  });

  it("offers Run migration plan for this application before its first run", async () => {
    renderTab({ planRuns: [] });
    await userEvent.click(
      await screen.findByRole("button", { name: "Run migration plan" })
    );
    expect(mockDialog.open).toHaveBeenCalledWith([
      { id: 1, name: "Customer Management" },
    ]);
  });

  it("says on hover why Run migration plan is off", async () => {
    const reason = "The plan has no ready agent.";
    renderTab({
      planRuns: [],
      applicationMigrations: {
        1: { ...ready, preflight: "blocked", preflightReason: reason },
      },
    });
    const start = await screen.findByRole("button", {
      name: "Run migration plan",
    });
    await userEvent.hover(start);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(reason);
    await userEvent.click(start);
    expect(mockDialog.open).not.toHaveBeenCalled();
  });

  it("offers no start to a user who cannot run plans", async () => {
    mockDialog.open = undefined;
    renderTab({ planRuns: [] });
    expect(await screen.findByText("No plan runs yet")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says so when the runs cannot be read, and keeps them once read", async () => {
    const failure = agenticError(500, "etcdserver: request timed out");
    const queryClient = renderTab({ planRuns: failure });
    expect(
      await screen.findByText("etcdserver: request timed out")
    ).toBeVisible();

    stubAgentic(server, { planRuns: [run("quarkus-x7k2p", 1)] });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("link", runLink("quarkus-x7k2p"));

    stubAgentic(server, { planRuns: failure });
    await act(() => queryClient.refetchQueries());
    expect(
      await screen.findByText(/The information shown could not be refreshed/)
    ).toBeVisible();
    expect(screen.getByRole("link", runLink("quarkus-x7k2p"))).toBeVisible();
  });

  it("keeps what was typed in the dialog through a failed refresh", async () => {
    mockDialog.modal = <input aria-label="Target branch" />;
    const queryClient = renderTab({ planRuns: [] });
    await screen.findByText("No plan runs yet");
    const branch = screen.getByRole("textbox", { name: "Target branch" });
    await userEvent.type(branch, "konveyor/mine");

    stubAgentic(server, { planRuns: agenticError(500) });
    await act(() => queryClient.refetchQueries());
    await screen.findByRole("button", { name: "Try again" });
    expect(branch).toBeInTheDocument();
    expect(branch).toHaveValue("konveyor/mine");
  });
});
