import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { BrowserRouter } from "react-router";

import { ApplicationMigrationView, PlanRun, StageRun } from "@app/agentic";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { agenticWorkflowRunsCreateScopes } from "@app/scopes";
import {
  AgenticFixtures,
  agenticError,
  recordAgenticWrites,
  recordProposedRequests,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
import {
  act,
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { DecoratedApplication } from "../../../useDecoratedApplications";

import { MigrationTab } from "./migration-tab";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const mockState = { canRun: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    mockState.canRun || scopes !== agenticWorkflowRunsCreateScopes,
}));

const RUN = "java-ee-to-quarkus-x7k2p";
const QUARKUS = { id: "java-ee-to-quarkus", name: "Java EE to Quarkus" };
const JAVA_EE = { id: 4, name: "Java EE Application" };
const REASON = "The agent hit its turn limit.";

const application = {
  id: 1,
  name: "Customer Management",
  archetypes: [JAVA_EE],
  repository: { kind: "git", url: "https://github.com/konveyor/example.git" },
  identities: [{ id: 5, name: "Git token", role: "source" }],
} as DecoratedApplication;

/** The application's migration before a run. */
const view = (
  overrides: Partial<ApplicationMigrationView> = {}
): ApplicationMigrationView => ({
  configured: true,
  intervention: "none",
  stages: [],
  preflight: "ready",
  migrationPaths: [
    {
      archetype: JAVA_EE,
      targetProfile: { id: 11, name: "Quarkus 3.x" },
      plan: QUARKUS,
    },
    { archetype: JAVA_EE, targetProfile: { id: 13, name: "Payara 6" } },
  ],
  ...overrides,
});

/** The migration of an application whose latest run is `RUN`. */
const withRun = (
  runPhase: ApplicationMigrationView["runPhase"],
  overrides: Partial<ApplicationMigrationView> = {}
) =>
  view({
    planRun: { id: RUN, name: RUN },
    planRunPlan: QUARKUS,
    runPhase,
    ...overrides,
  });

const stage = (
  order: number,
  name: string,
  status: StageRun["status"],
  output?: string
): StageRun => ({
  stageId: `s${order}`,
  name,
  agent: { id: "a1", name: "Migration Agent" },
  instructions: "",
  requiresApproval: true,
  order,
  status,
  output,
  ...(status !== "Pending" && { startedAt: "2026-11-10T10:07:00Z" }),
});

const run = (status: PlanRun["status"], stageRuns: StageRun[]): PlanRun => ({
  name: RUN,
  plan: QUARKUS,
  application: { id: 1, name: application.name },
  status,
  targetBranch: "konveyor/agentic-migration",
  createdAt: "2026-11-10T10:05:00Z",
  startedAt: "2026-11-10T10:07:00Z",
  stageRuns,
});

const awaiting = run("AwaitingApproval", [
  stage(1, "Prepare proposal", "AwaitingApproval"),
  stage(2, "Migrate", "Pending"),
]);
const failed = run("Failed", [
  stage(1, "Prepare proposal", "Succeeded"),
  stage(2, "Migrate", "Failed", REASON),
]);

const renderTab = (fixtures: AgenticFixtures) => {
  window.history.replaceState(null, "", "/applications/1?tab=migration");
  stubAgentic(server, fixtures);
  const notifications = createMockNotifications();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={notifications}>
        <BrowserRouter>
          <MigrationTab application={application} applicationId={1} />
        </BrowserRouter>
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );
  return { notifications, queryClient };
};

const latestRun = () =>
  screen.findByRole("region", { name: "Latest plan run" });

const expectLink = (scope: HTMLElement, name: string, href: string) =>
  expect(within(scope).getByRole("link", { name })).toHaveAttribute(
    "href",
    href
  );

beforeEach(() => {
  mockState.canRun = true;
});

describe("MigrationTab before a run", () => {
  it("says the application can start, and opens Run migration plan", async () => {
    renderTab({ applicationMigrations: { 1: view() }, plans: [] });
    const section = await latestRun();
    expect(screen.getByText("Ready to start")).toBeVisible();
    expect(section).toHaveTextContent("No plan runs yet");
    await userEvent.click(
      within(section).getByRole("button", { name: "Run migration plan" })
    );
    expect(
      await screen.findByRole("dialog", { name: /Run migration plan/ })
    ).toBeVisible();
  });

  it("lists the target profiles, each with its plan", async () => {
    renderTab({ applicationMigrations: { 1: view() } });
    const table = await screen.findByRole("grid", { name: "Target profiles" });
    const [, payara, quarkus] = within(table).getAllByRole("row");
    expect(payara).toHaveTextContent("Not assigned");
    expectLink(
      quarkus,
      "Quarkus 3.x",
      "/archetypes/4/target-profiles#target-profile-11"
    );
    expectLink(quarkus, QUARKUS.name, "/migration-plans/java-ee-to-quarkus");
  });

  it("says where to add a target profile when there is none", async () => {
    renderTab({
      applicationMigrations: {
        1: view({ configured: false, migrationPaths: [] }),
      },
    });
    await latestRun();
    expect(screen.getByText("Not configured")).toBeVisible();
    expectLink(
      document.body,
      "Create target profile",
      "/archetypes/4/target-profiles"
    );
  });

  it("says Unavailable for what the Hub did not report", async () => {
    renderTab({ applicationMigrations: {} });
    await latestRun();
    // The status and the target profiles.
    expect(screen.getAllByText("Unavailable")).toHaveLength(2);
  });

  it("keeps Run migration plan off while the application is blocked, and says why", async () => {
    const reason = "The plan has no ready agent.";
    renderTab({
      applicationMigrations: {
        1: view({ preflight: "blocked", preflightReason: reason }),
      },
    });
    await latestRun();
    const start = screen.getByRole("button", { name: "Run migration plan" });
    expect(start).toHaveAttribute("aria-disabled", "true");
    await userEvent.hover(start);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(reason);
    await userEvent.click(screen.getByRole("button", { name: "Blocked" }));
    expect(
      await screen.findByRole("dialog", { name: "Blocked" })
    ).toHaveTextContent(reason);
  });

  it("offers no start to a role that cannot run plans", async () => {
    mockState.canRun = false;
    renderTab({ applicationMigrations: { 1: view() } });
    expect(await latestRun()).toHaveTextContent("No plan runs yet");
    expect(
      screen.queryByRole("button", { name: "Run migration plan" })
    ).toBeNull();
  });

  it("says so when the migration cannot be read, with Try again", async () => {
    renderTab({ applicationMigrations: agenticError(403, "Scope missing") });
    expect(await screen.findByText("Scope missing")).toBeVisible();
    expect(screen.queryByText("No plan runs yet")).toBeNull();
    stubAgentic(server, { applicationMigrations: { 1: view() } });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await latestRun()).toBeVisible();
  });
});

describe("MigrationTab with a run", () => {
  it("shows the latest run, its branch and what it committed", async () => {
    const branchUrl = "https://github.com/konveyor/example/tree/migration";
    renderTab({
      applicationMigrations: {
        1: withRun("Succeeded", {
          result: {
            repositoryName: "example",
            targetBranch: "konveyor/agentic-migration",
            branchUrl,
            commits: [
              {
                hash: "a1b2c3d",
                message: "Move to Jakarta EE namespaces",
                stageName: "Migrate",
              },
            ],
          },
        }),
      },
      planRuns: [run("Succeeded", [stage(1, "Migrate", "Succeeded")])],
    });
    const section = await latestRun();
    expect(
      await within(section).findByRole("grid", { name: "Stages" })
    ).toHaveTextContent("Migrate");
    expectLink(section, RUN, `/plan-runs/${RUN}`);
    expect(
      within(section).getByRole("link", { name: /konveyor\/agentic-migration/ })
    ).toHaveAttribute("href", branchUrl);
    expect(screen.getByRole("grid", { name: "Commits" })).toHaveTextContent(
      "Move to Jakarta EE namespaces"
    );
  });

  it.each<[string, PlanRun]>([
    [
      "Waiting to start",
      {
        ...run("Pending", [stage(1, "Migrate", "Pending")]),
        startedAt: undefined,
        waitingReason: REASON,
      },
    ],
    [
      "On hold",
      {
        ...run("Running", [stage(1, "Migrate", "Pending")]),
        heldReason: REASON,
      },
    ],
  ])("says why the latest run is %s", async (term, planRun) => {
    renderTab({
      applicationMigrations: { 1: withRun(planRun.status) },
      planRuns: [planRun],
    });
    await userEvent.click(
      await within(await latestRun()).findByRole("button", { name: term })
    );
    expect(await screen.findByRole("dialog", { name: term })).toHaveTextContent(
      REASON
    );
  });

  it("approves the stage that waits, after the confirm", async () => {
    const writes = recordAgenticWrites(server, "planRuns", {
      decide: () => undefined,
    });
    const { notifications } = renderTab({
      applicationMigrations: { 1: withRun("AwaitingApproval") },
      planRuns: [awaiting],
    });
    const section = await latestRun();
    await userEvent.click(
      await within(section).findByRole("button", {
        name: "Approve and continue",
      })
    );
    const confirm = await screen.findByRole("dialog");
    expect(writes.decide).toEqual([]);
    await userEvent.click(
      within(confirm).getByRole("button", { name: "Approve and continue" })
    );
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Prepare proposal approved for Customer Management",
        variant: "success",
      })
    );
    expect(writes.decide).toEqual([
      { name: RUN, stageId: "s1", decision: "approve" },
    ]);
  });

  it("offers no decision to a role that cannot run plans", async () => {
    mockState.canRun = false;
    renderTab({
      applicationMigrations: { 1: withRun("AwaitingApproval") },
      planRuns: [awaiting],
    });
    expect(
      await screen.findByText(/Prepare proposal needs approval/)
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /Approve|Reject/ })).toBeNull();
  });

  it("says once why a run failed, links to the stage and runs its plan again", async () => {
    renderTab({
      applicationMigrations: { 1: withRun("Failed") },
      planRuns: [failed],
      plans: [{ ...QUARKUS, description: "", stages: [] }],
    });
    const section = await latestRun();
    expect(
      await within(section).findAllByText(new RegExp(REASON))
    ).toHaveLength(1);
    expectLink(section, "Review stage", `/plan-runs/${RUN}/stages/s2?tab=logs`);
    await userEvent.click(
      within(section).getByRole("button", { name: "Run again" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: /Run migration plan/,
    });
    expect(
      (await within(dialog).findAllByText(QUARKUS.name)).length
    ).toBeGreaterThan(0);
  });

  it("keeps what was typed in Run again when a newer run starts", async () => {
    const plans = [{ ...QUARKUS, description: "", stages: [] }];
    const { queryClient } = renderTab({
      applicationMigrations: { 1: withRun("Failed") },
      planRuns: [failed],
      plans,
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "Run again" })
    );
    const branch = await screen.findByRole("textbox", {
      name: /Target branch/,
    });
    await userEvent.clear(branch);
    await userEvent.type(branch, "konveyor/mine");

    const newer = "java-ee-to-quarkus-b4m9q";
    stubAgentic(server, {
      applicationMigrations: {
        1: withRun("Failed", { planRun: { id: newer, name: newer } }),
      },
      planRuns: [{ ...failed, name: newer }, failed],
      plans,
    });
    await act(() => queryClient.refetchQueries());
    // The open dialog hides the page behind it.
    await screen.findByRole("link", { name: newer, hidden: true });
    expect(branch).toBeInTheDocument();
    expect(branch).toHaveValue("konveyor/mine");
  });

  it("says a run that cannot be read could not be loaded, and links to it", async () => {
    renderTab({
      applicationMigrations: { 1: withRun("Running") },
      planRuns: agenticError(403),
    });
    const section = await latestRun();
    expect(section).toHaveTextContent("Plan run could not be loaded");
    expectLink(section, "View plan run", `/plan-runs/${RUN}`);
  });

  it("keeps what it read through a failed refresh, and says so", async () => {
    const { queryClient } = renderTab({
      applicationMigrations: { 1: withRun("Succeeded") },
      planRuns: [run("Succeeded", [])],
    });
    await screen.findByRole("link", { name: RUN });
    stubAgentic(server, { applicationMigrations: agenticError(502) });
    await act(() => queryClient.refetchQueries());
    expect(
      await screen.findByText(/The information shown could not be refreshed/)
    ).toBeVisible();
    expect(screen.getByRole("link", { name: RUN })).toBeVisible();
  });

  it("points to a running stage that asks for approval of each action", async () => {
    // Without `stageApproval`, the approvals are in the stage's live session.
    withoutCapabilities();
    server.use(http.get("/hub/*", () => HttpResponse.json([])));
    renderTab({
      planRuns: [run("Running", [stage(1, "Migrate", "Running")])],
      plans: [],
      agents: [],
    });
    const section = await latestRun();
    expect(
      await within(section).findByRole("heading", {
        name: "Warning alert: Migrate's requests are denied while its page is closed",
      })
    ).toBeVisible();
    expectLink(section, "View stage", `/plan-runs/${RUN}/stages/s1`);
  });

  it("shows a failed run and asks for no proposed route, with every capability off", async () => {
    withoutCapabilities();
    server.use(http.get("/hub/*", () => HttpResponse.json([])));
    const proposed = recordProposedRequests(server);
    renderTab({ planRuns: [failed], plans: [], agents: [] });
    const section = await latestRun();
    expect(await within(section).findByText(new RegExp(REASON))).toBeVisible();
    expect(screen.queryByText("Target profiles")).toBeNull();
    // No logs there, so no Logs tab to open.
    expectLink(section, "Review stage", `/plan-runs/${RUN}/stages/s2`);
    expect(proposed.sent).toEqual([]);
    proposed.stop();
  });
});
