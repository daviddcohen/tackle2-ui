import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type { JsonBodyType } from "msw";
import { HttpResponse, http } from "msw/http";
import { BrowserRouter } from "react-router";

import {
  ApplicationMigrationMap,
  ApplicationMigrationView,
} from "@app/agentic";
import { Application } from "@app/api/models";
import {
  agenticWorkflowRunsCreateScopes,
  agenticWorkflowRunsReadScopes,
} from "@app/scopes";
import {
  AgenticFixtures,
  agenticError,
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

import { ApplicationsTable } from "./applications-table";

/* What the agentic API adds to the inventory. */

const mockState: { deniedScopes: string[]; openRunDialog: jest.Mock } = {
  deniedScopes: [],
  openRunDialog: jest.fn(),
};

// The overflow menu imports PF's ESM context directly; use the CommonJS build
// the rest of PF resolves to in Jest, so both share one context.
jest.mock(
  "@patternfly/react-core/dist/esm/components/OverflowMenu/OverflowMenuContext",
  () =>
    jest.requireActual(
      "@patternfly/react-core/dist/js/components/OverflowMenu/OverflowMenuContext"
    )
);
jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    !scopes.some((scope) => mockState.deniedScopes.includes(scope)),
}));
jest.mock(
  "@app/pages/agentic/components/run-migration-plan/run-migration-plan-dialog",
  () => ({
    useRunMigrationPlanDialog: () => ({
      open: mockState.openRunDialog,
      modal: null,
    }),
  })
);

const application = (
  id: number,
  name: string,
  overrides: Partial<Application> = {}
): Application => ({
  id,
  name,
  migrationWave: null,
  tags: [],
  archetypes: [],
  assessments: [],
  repository: { kind: "git", url: "https://git.example.com/app" },
  identities: [{ id: 5, name: "Git token", role: "source" }],
  ...overrides,
});

const view = (
  overrides: Partial<ApplicationMigrationView> = {}
): ApplicationMigrationView => ({
  configured: true,
  intervention: "none",
  stages: [],
  preflight: "ready",
  ...overrides,
});

const APPLICATIONS = [
  application(1, "Billing"),
  application(2, "Claims"),
  application(3, "Customers"),
];
const BLOCKED = "The plan has no ready agent.";
const MIGRATIONS: ApplicationMigrationMap = {
  1: view({ runPhase: "Succeeded" }),
  2: view({ preflight: "blocked", preflightReason: BLOCKED }),
  3: view({
    runPhase: "AwaitingApproval",
    intervention: "actionRequired",
    planRunPlan: { id: "java-ee-to-quarkus", name: "Java EE to Quarkus" },
    currentStage: "Migrate",
  }),
};

const migrationReads = jest.fn();
let queryClient: QueryClient;

const renderTable = ({
  applications = APPLICATIONS,
  applicationMigrations = () => {
    migrationReads();
    return MIGRATIONS;
  },
}: {
  applications?: Application[];
  applicationMigrations?: AgenticFixtures["applicationMigrations"];
} = {}) => {
  window.history.replaceState(null, "", "/applications");
  server.use(http.get("/hub/*", () => HttpResponse.json([])));
  stubAgentic(server, { applicationMigrations });
  server.use(
    http.get("/hub/applications", () =>
      HttpResponse.json(applications as JsonBodyType)
    )
  );
  queryClient = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ApplicationsTable />
      </BrowserRouter>
    </QueryClientProvider>
  );
};

const row = (name: string) =>
  screen.findByRole("row", { name: new RegExp(name) });

const names = () =>
  screen
    .getAllByRole("row")
    .flatMap(
      (tableRow) =>
        APPLICATIONS.find(({ name }) => tableRow.textContent?.includes(name))
          ?.name ?? []
    );

const migrationHeader = () =>
  screen.queryByRole("columnheader", { name: "Migration" });

/** The row menu's Run migration plan. */
const runAction = async (name: string) => {
  await userEvent.click(
    within(await row(name)).getByRole("button", { name: "Row actions" })
  );
  await screen.findByRole("menuitem", { name: "Delete" });
  return screen.queryByRole("menuitem", { name: "Run migration plan" });
};

beforeEach(() => {
  mockState.deniedScopes = [];
  mockState.openRunDialog.mockClear();
  migrationReads.mockClear();
  window.localStorage.clear();
});

// The next test would answer, and count, a read that is still on its way.
afterEach(() => waitFor(() => expect(queryClient.isFetching()).toBe(0)));

it("shows a spinner, not an empty inventory, until it is read", async () => {
  renderTable();
  expect(screen.getByRole("progressbar")).toBeVisible();
  expect(await row("Billing")).toBeVisible();
});

describe("The inventory's Migration column", () => {
  it("links each status to the Migration tab, with the run's plan and stage", async () => {
    renderTable();
    const status = await screen.findByText("Action required");
    expect(status.closest("a")).toHaveAttribute(
      "href",
      "/applications/3?tab=migration"
    );
    expect(await row("Customers")).toHaveTextContent(
      /Java EE to Quarkus.*Migrate/
    );
  });

  it("says why an application is blocked", async () => {
    renderTable();
    await userEvent.hover(await screen.findByRole("link", { name: "Blocked" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(BLOCKED);
  });

  it.each([
    ["Waiting to start", "Pending", { waitingReason: BLOCKED }],
    ["On hold", "Running", { heldReason: BLOCKED }],
  ] as const)("says why a run is %s", async (term, runPhase, reason) => {
    const planRunPlan = {
      id: "java-ee-to-quarkus",
      name: "Java EE to Quarkus",
    };
    renderTable({
      applicationMigrations: { 1: view({ runPhase, planRunPlan, ...reason }) },
    });
    await userEvent.hover(await screen.findByRole("link", { name: runPhase }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(BLOCKED);
    expect(await row("Billing")).toHaveTextContent(
      new RegExp(`Java EE to Quarkus.*${term}`)
    );
  });

  it("sorts by urgency", async () => {
    renderTable();
    await screen.findByRole("link", { name: "Blocked" });
    expect(names()).toEqual(["Billing", "Claims", "Customers"]);
    await userEvent.click(
      within(migrationHeader()!).getByRole("button", { name: "Migration" })
    );
    expect(names()).toEqual(["Customers", "Claims", "Billing"]);
  });

  it("filters to the applications that need action", async () => {
    renderTable();
    expect(await screen.findByText(/1 application needs action/)).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Show applications" })
    );
    expect(names()).toEqual(["Customers"]);
  });

  it("asks for no action, and filters by none, on a Hub without approvals", async () => {
    withCapabilities({ stageApproval: false });
    renderTable();
    await screen.findByRole("link", { name: "Blocked" });
    expect(screen.queryByText(/needs action/)).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: "Name" })[0]);
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Migration status" })
    );
    await userEvent.click(
      screen.getByRole("combobox", { name: "Type to filter" })
    );
    expect(screen.getByRole("menuitem", { name: "Running" })).toBeVisible();
    expect(
      screen.queryByRole("menuitem", { name: "Action required" })
    ).toBeNull();
  });

  it("says Unavailable when the statuses cannot be read, and keeps them once read", async () => {
    const failure = agenticError(500, "etcdserver: request timed out");
    renderTable({ applicationMigrations: failure });
    expect(
      await screen.findByText("Migration status could not be loaded", {
        exact: false,
      })
    ).toBeVisible();
    expect(await row("Billing")).toHaveTextContent("Unavailable");

    stubAgentic(server, { applicationMigrations: MIGRATIONS });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("link", { name: "Succeeded" });

    stubAgentic(server, { applicationMigrations: failure });
    await act(() => queryClient.refetchQueries());
    expect(
      await screen.findByText(/The information shown could not be refreshed/)
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Succeeded" })).toBeVisible();
  });

  it("is left out, and nothing read, for a user who cannot read runs", async () => {
    mockState.deniedScopes = agenticWorkflowRunsReadScopes;
    renderTable();
    await row("Billing");
    expect(migrationHeader()).toBeNull();
    expect(migrationReads).not.toHaveBeenCalled();
  });

  it("joins the columns a user chose before it existed", async () => {
    window.localStorage.setItem(
      "applications",
      JSON.stringify([
        { id: "name", label: "Name", isVisible: true },
        { id: "review", label: "Review", isVisible: false },
        { id: "tags", label: "Tags", isVisible: true },
      ])
    );
    renderTable();
    await row("Billing");
    expect(migrationHeader()).toBeVisible();
    expect(screen.queryByRole("columnheader", { name: "Review" })).toBeNull();
  });
});

describe("The inventory's Run migration plan", () => {
  it("opens for the row's application", async () => {
    renderTable();
    await userEvent.click((await runAction("Billing"))!);
    expect(mockState.openRunDialog).toHaveBeenCalledWith([
      { id: 1, name: "Billing" },
    ]);
  });

  it("opens for the selected applications", async () => {
    renderTable();
    for (const name of ["Billing", "Customers"])
      await userEvent.click(within(await row(name)).getByRole("checkbox"));
    await userEvent.click(
      screen.getByRole("button", { name: "Application actions" })
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Run migration plan" })
    );
    expect(mockState.openRunDialog).toHaveBeenCalledWith([
      { id: 1, name: "Billing" },
      { id: 3, name: "Customers" },
    ]);
  });

  it.each<[string, Partial<Application>, string]>([
    ["is blocked", {}, BLOCKED],
    ["has no repository", { repository: undefined }, "No source repository"],
  ])(
    "is off for an application that %s, with the reason",
    async (_case, overrides, reason) => {
      renderTable({ applications: [application(2, "Claims", overrides)] });
      await screen.findByRole("link", { name: "Blocked" });
      const run = await runAction("Claims");
      expect(run).toHaveAttribute("aria-disabled", "true");
      await userEvent.hover(run!);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(reason);
    }
  );

  it("stays on for an application no plan is configured for", async () => {
    renderTable({
      applicationMigrations: {
        1: view({ configured: false, preflight: "blocked" }),
      },
    });
    await screen.findAllByRole("link", { name: "Not configured" });
    expect(await runAction("Billing")).not.toHaveAttribute(
      "aria-disabled",
      "true"
    );
  });

  it("is not offered to a user who cannot run plans", async () => {
    mockState.deniedScopes = agenticWorkflowRunsCreateScopes;
    renderTable();
    expect(await runAction("Billing")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(
      screen.getByRole("button", { name: "Application actions" })
    );
    await screen.findByRole("menuitem", { name: "Delete" });
    expect(
      screen.queryByRole("menuitem", { name: "Run migration plan" })
    ).toBeNull();
  });
});
