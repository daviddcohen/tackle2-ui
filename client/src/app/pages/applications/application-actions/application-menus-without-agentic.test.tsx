jest.unmock("react-router-dom");

import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { Application, TaskDashboard } from "@app/api/models";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { render, screen, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import ApplicationDetail from "../application-detail/application-detail";
import { ApplicationsTable } from "../applications-table/applications-table";
import { DecoratedApplication } from "../useDecoratedApplications";

/*
 * Both application pages without the agentic API: upstream's menus, tabs
 * and columns only, and no migrations are asked for. Every scope is granted
 * and the application has an assessment, a review and a running analysis,
 * so every item is offered.
 */

const mockState = {
  cancelTask: jest.fn(),
  deleteApplications: jest.fn(),
  fetchMigrations: jest.fn(),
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
  isAgenticEnabled: false,
}));

jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => true,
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
    applications: applications.length > 0 ? [mockApplication] : [],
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

/** Upstream's row actions after Edit. */
const UPSTREAM_ENTRIES = [
  "actions.assess",
  "actions.discardAssessment",
  "actions.review",
  "actions.discardReview",
  SEPARATOR,
  "actions.manageDependencies",
  "actions.manageCredentials",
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

describe("Application pages without the agentic API", () => {
  beforeEach(() => {
    // Served if asked for, so a request would be recorded, not just warned about.
    stubAgentic(server, {
      applicationMigrations: (request) => {
        mockState.fetchMigrations(request.applicationIds);
        return {};
      },
    });
  });

  it("the inventory has upstream's row actions and columns, and asks for no migrations", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/applications"]}>
        <ApplicationsTable />
      </MemoryRouter>
    );
    const row = screen.getByRole("row", { name: /Customer Management/ });
    await user.click(
      within(row).getByRole("button", { name: "actions.rowActions" })
    );
    expect(menuEntries()).toEqual(UPSTREAM_ENTRIES);
    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("columnheader", {
        name: "agentic.execution.columnTitle",
      })
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Application actions" })
    );
    expect(
      screen.queryByRole("menuitem", {
        name: "agentic.execution.startMigration",
      })
    ).toBeNull();
    expect(mockState.fetchMigrations).not.toHaveBeenCalled();
  });

  it("the details page has upstream's tabs and the same actions after Edit", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/applications/1"]}>
        <Routes>
          <Route
            path={DevPaths.applicationDetails}
            element={<ApplicationDetail />}
          />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "terms.details",
      "terms.tags",
      "terms.reports",
      "terms.review",
      "terms.tasks",
      "terms.platform",
    ]);
    // The open upstream tab is named by a (screen reader only) h2 under the h1.
    expect(
      screen.getByRole("heading", { level: 2, name: "terms.details" })
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "terms.actions" }));
    expect(menuEntries()).toEqual([
      "actions.edit",
      SEPARATOR,
      ...UPSTREAM_ENTRIES,
    ]);
  });
});
