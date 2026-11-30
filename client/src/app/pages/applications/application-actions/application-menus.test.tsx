jest.unmock("react-router-dom");

import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { DevPaths, Paths } from "@app/Paths";
import { ApplicationMigrationMap } from "@app/agentic";
import { Application, TaskDashboard } from "@app/api/models";
import {
  agenticWorkflowRunsCreateScopes,
  dependenciesWriteScopes,
} from "@app/scopes";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { createLocationProbe } from "@app/test-config/location-probe";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { formatPath } from "@app/utils/utils";
import { server } from "@mocks/server";

import ApplicationDetail from "../application-detail/application-detail";
import { ApplicationsTable } from "../applications-table/applications-table";
import { DecoratedApplication } from "../useDecoratedApplications";

/*
 * The inventory row kebab and the details page's Actions menu come from one
 * implementation: the same items in the same order with the same
 * separators, disabled and danger states. The row shows Edit as its pencil
 * button and adds Run migration plan; the details page lists Edit first.
 * Every scope is granted unless a test denies one, and the application has
 * an assessment, a review and a running analysis, so every item is offered.
 */

const mockState: {
  cancelTask: jest.Mock;
  deleteApplications: jest.Mock;
  application?: DecoratedApplication;
  deniedScopes: string[];
} = {
  cancelTask: jest.fn(),
  deleteApplications: jest.fn(),
  deniedScopes: [],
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

jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    !scopes.some((scope) => mockState.deniedScopes.includes(scope)),
}));

const mockApplicationBase: Application = {
  id: 1,
  name: "Customer Management",
  migrationWave: null,
  tags: [],
  archetypes: [],
  assessments: [{ id: 4, name: "Legacy Pathfinder" }],
  review: { id: 5, name: "Customer Management" },
};

const mockApplication: DecoratedApplication = {
  ...mockApplicationBase,
  _: mockApplicationBase,
  tasks: {
    exist: true,
    latestHasCanceled: false,
    latestHasFailed: false,
    latestHasQueued: false,
    latestHasRunning: true,
    latestHasSuccess: false,
    latestHasSuccessWithErrors: false,
    currentAnalyzer: { id: 7, state: "Running" } as TaskDashboard,
  },
  tasksByKind: {},
  tasksStatus: "Running",
  assessmentStatus: {
    isDirectlyAssessed: true,
    directStatus: "complete",
    inheritedStatus: "none",
  },
  isReadyForRetrieveConfigurations: false,
  isReadyForGenerateAssets: false,
  direct: {},
};

// The upstream tabs are not the subject and pull in ESM-only modules.
jest.mock("../application-detail-drawer/tab-details-content", () => ({
  TabDetailsContent: () => null,
}));

jest.mock("@app/queries/applications", () => ({
  ...jest.requireActual("@app/queries/applications"),
  useFetchApplications: () => ({
    data: [mockApplicationBase],
    isFetching: false,
    error: null,
  }),
  useFetchApplicationById: () => ({
    application: mockApplicationBase,
    isFetching: false,
    fetchError: null,
  }),
  useBulkDeleteApplicationMutation: (onSuccess: (count: number) => void) => ({
    mutate: ({ ids }: { ids: number[] }) => {
      mockState.deleteApplications(ids);
      onSuccess(ids.length);
    },
  }),
}));

jest.mock("@app/queries/tags", () => ({
  ...jest.requireActual("@app/queries/tags"),
  useFetchTagsWithTagItems: () => ({ tagItems: [] }),
}));

jest.mock("@app/queries/tasks", () => ({
  ...jest.requireActual("@app/queries/tasks"),
  useFetchTaskDashboard: () => ({ tasks: [] }),
  useCancelTaskMutation: () => ({ mutate: mockState.cancelTask }),
}));

jest.mock("../useDecoratedApplications", () => ({
  ...jest.requireActual("../useDecoratedApplications"),
  useDecoratedApplications: (applications: Application[]) => ({
    applications:
      applications.length > 0 ? [mockState.application ?? mockApplication] : [],
    applicationNames: [mockApplication.name],
    referencedArchetypeRefs: [],
    referencedBusinessServiceRefs: [],
    referencedPlatformRefs: [],
  }),
}));

jest.mock(
  "@app/pages/agentic/components/run-migration-plan/run-migration-plan-launcher",
  () => ({
    useRunMigrationPlanLauncher: () => ({ open: jest.fn(), modal: null }),
  })
);

const migrations: ApplicationMigrationMap = {
  1: {
    configured: true,
    intervention: "none",
    stages: [],
    preflight: "ready",
    plan: { id: "1", name: "Java EE to Quarkus" },
  },
};

const SEPARATOR = "|";

const DISABLED = " (disabled)";
const DANGER = " (danger)";

/** The open menu's items (with their disabled and danger states) and separators, in order. */
const menuEntries = () =>
  Array.from(
    screen
      .getByRole("menu")
      .querySelectorAll<HTMLElement>("[role=menuitem], [role=separator], hr")
  ).map((entry) => {
    if (entry.getAttribute("role") !== "menuitem") return SEPARATOR;
    const isDisabled =
      entry.hasAttribute("disabled") ||
      entry.getAttribute("aria-disabled") === "true";
    const isDanger = !!entry.closest("li")?.classList.contains("pf-m-danger");
    return (
      (entry.textContent ?? "") +
      (isDisabled ? DISABLED : "") +
      (isDanger ? DANGER : "")
    );
  });

/** What both menus offer after Edit (and after the row's Run migration plan). */
const SHARED_ENTRIES = [
  "actions.assess",
  "actions.discardAssessment",
  "actions.review",
  "actions.discardReview",
  SEPARATOR,
  "actions.manageDependencies",
  "actions.manageCredentials",
  "agentic.skill.manageSkills.title",
  SEPARATOR,
  "actions.analysisDetails",
  "actions.cancelAnalysis",
  SEPARATOR,
  // Not ready: the application has no successful analysis.
  "actions.retrieveConfigurations" + DISABLED,
  "actions.generateAssets" + DISABLED,
  SEPARATOR,
  "actions.delete" + DANGER,
];

const renderInventory = async () => {
  render(
    <MemoryRouter initialEntries={["/applications"]}>
      <ApplicationsTable />
    </MemoryRouter>
  );
  // The row's migration has arrived, so Run migration plan shows its state.
  await screen.findByText("agentic.migrationStatus.preflightReady");
};

const renderDetail = () => {
  const probe = createLocationProbe();
  render(
    <MemoryRouter initialEntries={["/applications/1"]}>
      <Routes>
        <Route
          path={DevPaths.applicationDetails}
          element={<ApplicationDetail />}
        />
        <Route path="*" element={null} />
      </Routes>
      <probe.LocationProbe />
    </MemoryRouter>
  );
  return probe;
};

const rowActionsToggle = () =>
  within(screen.getByRole("row", { name: /Customer Management/ })).getByRole(
    "button",
    { name: "actions.rowActions" }
  );

const detailActionsToggle = () =>
  screen.getByRole("button", { name: "terms.actions" });

const openRowActions = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(rowActionsToggle());

const openDetailActions = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(detailActionsToggle());

const MENUS = [
  {
    menu: "the inventory row kebab",
    renderPage: renderInventory,
    openMenu: openRowActions,
    toggle: rowActionsToggle,
  },
  {
    menu: "the details page",
    renderPage: renderDetail,
    openMenu: openDetailActions,
    toggle: detailActionsToggle,
  },
];

describe("Application action menus", () => {
  beforeEach(() => {
    mockState.application = undefined;
    mockState.deniedScopes = [];
    stubAgentic(server, { applicationMigrations: migrations });
  });

  it("lists the shared actions in the inventory row kebab, after Run migration plan", async () => {
    const user = userEvent.setup();
    await renderInventory();
    await openRowActions(user);
    expect(menuEntries()).toEqual([
      "agentic.execution.startMigration",
      SEPARATOR,
      ...SHARED_ENTRIES,
    ]);
    // Edit is the row's pencil button, outside the kebab.
    expect(
      within(
        screen.getByRole("row", { name: /Customer Management/ })
      ).getByRole("button", { name: "actions.edit" })
    ).toBeVisible();
  });

  it("lists the same actions in the details page's Actions menu, after Edit", async () => {
    const user = userEvent.setup();
    renderDetail();
    await openDetailActions(user);
    expect(menuEntries()).toEqual([
      "actions.edit",
      SEPARATOR,
      ...SHARED_ENTRIES,
    ]);
  });

  it("leaves Run migration plan out of the row kebab without the run write scope, and the details page's menu as it is", async () => {
    mockState.deniedScopes = agenticWorkflowRunsCreateScopes;
    const user = userEvent.setup();
    const { unmount } = render(
      <MemoryRouter initialEntries={["/applications"]}>
        <ApplicationsTable />
      </MemoryRouter>
    );
    // Without the scope the Migration column still shows the migration.
    await screen.findByText("agentic.migrationStatus.preflightReady");
    await openRowActions(user);
    expect(menuEntries()).toEqual(SHARED_ENTRIES);
    unmount();

    renderDetail();
    await openDetailActions(user);
    expect(menuEntries()).toEqual([
      "actions.edit",
      SEPARATOR,
      ...SHARED_ENTRIES,
    ]);
  });

  it.each(MENUS)(
    "leaves Manage dependencies out of $menu without the dependencies write scope",
    async ({ renderPage, openMenu }) => {
      mockState.deniedScopes = dependenciesWriteScopes;
      const user = userEvent.setup();
      await renderPage();
      await openMenu(user);
      const entries = menuEntries();
      expect(entries).toContain("actions.manageCredentials");
      expect(entries).not.toContain("actions.manageDependencies");
    }
  );

  it.each(MENUS)(
    "cancels the running analysis at once from $menu",
    async ({ renderPage, openMenu }) => {
      const user = userEvent.setup();
      await renderPage();
      await openMenu(user);
      await user.click(
        screen.getByRole("menuitem", { name: "actions.cancelAnalysis" })
      );
      expect(mockState.cancelTask).toHaveBeenCalledWith(7);
      expect(screen.queryByRole("dialog")).toBeNull();
    }
  );

  it("asks about the archetype assessment before assessing from the details page", async () => {
    mockState.application = {
      ...mockApplication,
      archetypes: [{ id: 9, name: "Java EE" }],
      assessmentStatus: {
        isDirectlyAssessed: false,
        directStatus: "none",
        inheritedStatus: "complete",
      },
    };
    const user = userEvent.setup();
    const probe = renderDetail();
    await openDetailActions(user);
    await user.click(screen.getByRole("menuitem", { name: "actions.assess" }));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("message.overrideAssessmentConfirmation")
    ).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "actions.viewArchetypes" })
    );
    expect(probe.location().pathname).toBe(
      formatPath(Paths.viewArchetypes, { applicationId: 1, archetypeId: 9 })
    );
  });

  it("deletes after the confirm and leaves the details page for the inventory", async () => {
    const user = userEvent.setup();
    const probe = renderDetail();
    await openDetailActions(user);
    await user.click(screen.getByRole("menuitem", { name: "actions.delete" }));
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "actions.delete" })
    );
    expect(mockState.deleteApplications).toHaveBeenCalledWith([1]);
    expect(probe.location().pathname).toBe(DevPaths.applications);
  });

  it.each(MENUS)(
    "gives focus back to $menu's toggle when a dialog it opened closes",
    async ({ renderPage, openMenu, toggle }) => {
      const user = userEvent.setup();
      await renderPage();
      for (const item of ["actions.manageDependencies", "actions.delete"]) {
        await openMenu(user);
        await user.click(screen.getByRole("menuitem", { name: item }));
        expect(await screen.findByRole("dialog")).toBeVisible();
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(toggle()).toHaveFocus();
      }
    }
  );
});
