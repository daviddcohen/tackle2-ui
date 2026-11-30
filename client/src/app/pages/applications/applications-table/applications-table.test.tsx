jest.unmock("react-router-dom");

import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import {
  ApplicationMigrationMap,
  ApplicationMigrationView,
  getMigrationDisplayStatus,
} from "@app/agentic";
import { Application } from "@app/api/models";
import { serializeFilterUrlParams } from "@app/hooks/table-controls";
import { statusPresentation } from "@app/pages/agentic/components/agentic-status";
import {
  agenticSkillsWriteScopes,
  agenticWorkflowRunsCreateScopes,
} from "@app/scopes";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { DecoratedApplication } from "../useDecoratedApplications";

import { ApplicationsTable } from "./applications-table";

/*
 * The inventory's agentic actions only. The Hub reads are stubbed so the
 * table renders one application; scope gates are the subject.
 */

const mockState: {
  canRun: boolean;
  canManageSkills: boolean;
  /** The launcher's `open`. */
  open: jest.Mock;
  migration: ApplicationMigrationView;
  /** A second application (id 2) and its migration, when a test needs one. */
  other?: { name: string; migration: ApplicationMigrationView };
} = {
  canRun: true,
  canManageSkills: true,
  open: jest.fn(),
  migration: {
    configured: true,
    intervention: "none",
    stages: [],
    preflight: "ready",
    plan: { id: "1", name: "Java EE to Quarkus" },
  },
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
    scopes === agenticSkillsWriteScopes
      ? mockState.canManageSkills
      : scopes.some((scope) => agenticWorkflowRunsCreateScopes.includes(scope))
        ? mockState.canRun
        : true,
}));

const mockApplicationBase: Application = {
  id: 1,
  name: "Customer Management",
  migrationWave: null,
  tags: [],
  archetypes: [],
  assessments: [],
};

const mockApplication: DecoratedApplication = {
  ...mockApplicationBase,
  _: mockApplicationBase,
  tasks: {
    exist: false,
    latestHasCanceled: false,
    latestHasFailed: false,
    latestHasQueued: false,
    latestHasRunning: false,
    latestHasSuccess: false,
    latestHasSuccessWithErrors: false,
    currentAnalyzer: undefined,
  },
  tasksByKind: {},
  tasksStatus: "None",
  assessmentStatus: {
    isDirectlyAssessed: false,
    directStatus: "none",
    inheritedStatus: "none",
  },
  isReadyForRetrieveConfigurations: false,
  isReadyForGenerateAssets: false,
  direct: {},
};

const mockApplications = (): DecoratedApplication[] =>
  mockState.other != null
    ? [
        mockApplication,
        {
          ...mockApplication,
          id: 2,
          name: mockState.other.name,
          _: { ...mockApplicationBase, id: 2, name: mockState.other.name },
        },
      ]
    : [mockApplication];

jest.mock("@app/queries/applications", () => ({
  ...jest.requireActual("@app/queries/applications"),
  useFetchApplications: () => ({
    data: mockApplications(),
    isFetching: false,
    error: null,
  }),
}));

jest.mock("@app/queries/tags", () => ({
  ...jest.requireActual("@app/queries/tags"),
  useFetchTagsWithTagItems: () => ({ tagItems: [] }),
}));

jest.mock("@app/queries/tasks", () => ({
  ...jest.requireActual("@app/queries/tasks"),
  useFetchTaskDashboard: () => ({ tasks: [] }),
}));

jest.mock("../useDecoratedApplications", () => ({
  ...jest.requireActual("../useDecoratedApplications"),
  useDecoratedApplications: () => ({
    applications: mockApplications(),
    applicationNames: mockApplications().map(({ name }) => name),
    referencedArchetypeRefs: [],
    referencedBusinessServiceRefs: [],
    referencedPlatformRefs: [],
  }),
}));

// The launcher gives no `open` without the run write scope, like the real one.
jest.mock(
  "@app/pages/agentic/components/run-migration-plan/run-migration-plan-launcher",
  () => ({
    useRunMigrationPlanLauncher: () => ({
      open: mockState.canRun ? mockState.open : undefined,
      modal: null,
    }),
  })
);

// The migrations are read when asked for, so a test can set them first. The
// Manage skills dialog reads the skills.
beforeEach(() =>
  stubAgentic(server, {
    applicationMigrations: (): ApplicationMigrationMap =>
      mockState.other != null
        ? { 1: mockState.migration, 2: mockState.other.migration }
        : { 1: mockState.migration },
    skills: [],
  })
);

/** Renders the inventory and waits until the first row's migration is shown. */
const renderTable = async (initialEntry = "/applications") => {
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ApplicationsTable />
    </MemoryRouter>
  );
  const status = getMigrationDisplayStatus(mockState.migration);
  await screen.findAllByText(statusPresentation.migration[status].labelKey);
};

const runItem = () =>
  screen.queryByRole("menuitem", { name: "agentic.execution.startMigration" });

const openToolbarKebab = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Application actions" }));

const rowActionsToggle = () =>
  within(screen.getByRole("row", { name: /Customer Management/ })).getByRole(
    "button",
    { name: "actions.rowActions" }
  );

const openRowActions = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(rowActionsToggle());

describe("ApplicationsTable agentic actions", () => {
  beforeEach(() => {
    mockState.canRun = true;
    mockState.canManageSkills = true;
    mockState.open = jest.fn();
    mockState.migration = {
      ...mockState.migration,
      preflight: "ready",
      preflightReason: undefined,
    };
  });

  it("offers Run migration plan in the toolbar kebab and the row actions", async () => {
    const user = userEvent.setup();
    await renderTable();
    await openToolbarKebab(user);
    expect(runItem()).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await openRowActions(user);
    expect(runItem()).toBeInTheDocument();
    expect(runItem()).not.toHaveAttribute("aria-disabled", "true");
  });

  it("offers Run migration plan nowhere without the run write scope", async () => {
    mockState.canRun = false;
    const user = userEvent.setup();
    await renderTable();
    await openToolbarKebab(user);
    expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(0);
    expect(runItem()).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await openRowActions(user);
    expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(0);
    expect(runItem()).not.toBeInTheDocument();
  });

  it("disables the row action of an application that cannot start", async () => {
    mockState.migration = {
      ...mockState.migration,
      preflight: "blocked",
      preflightReason: "A source control credential reference is missing.",
    };
    const user = userEvent.setup();
    await renderTable();
    await openRowActions(user);
    expect(runItem()).toHaveAttribute("aria-disabled", "true");
    await user.hover(runItem() as HTMLElement);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "A source control credential reference is missing."
    );
  });

  it("says only ready applications start when the server gives no reason", async () => {
    mockState.migration = {
      ...mockState.migration,
      preflight: "blocked",
      preflightReason: undefined,
    };
    const user = userEvent.setup();
    await renderTable();
    await openRowActions(user);
    expect(runItem()).toHaveAttribute("aria-disabled", "true");
    await user.hover(runItem() as HTMLElement);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "agentic.execution.readyOnly"
    );
  });

  it("offers Manage skills after Manage credentials and opens it for the application", async () => {
    const user = userEvent.setup();
    await renderTable();
    await openRowActions(user);
    const items = screen
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    expect(items.indexOf("agentic.skill.manageSkills.title")).toBe(
      items.indexOf("actions.manageCredentials") + 1
    );
    await user.click(
      screen.getByRole("menuitem", { name: "agentic.skill.manageSkills.title" })
    );
    expect(
      await screen.findByRole("dialog", {
        name: "agentic.skill.manageSkills.titleFor",
      })
    ).toBeInTheDocument();
  });

  it("opens Manage skills from the row menu with the keyboard and returns focus to the toggle", async () => {
    const user = userEvent.setup();
    await renderTable();
    const toggle = rowActionsToggle();
    await chooseFromMenu(user, toggle, "agentic.skill.manageSkills.title");
    await screen.findByRole("dialog", {
      name: "agentic.skill.manageSkills.titleFor",
    });
    await user.keyboard("{Escape}");
    // A modal that fades out returns focus once it is gone.
    await waitFor(() => expect(toggle).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens Run migration plan for the row's application from its menu with the keyboard", async () => {
    const user = userEvent.setup();
    await renderTable();
    await chooseFromMenu(
      user,
      rowActionsToggle(),
      "agentic.execution.startMigration"
    );
    expect(mockState.open).toHaveBeenCalledWith([
      { id: 1, name: "Customer Management" },
    ]);
  });

  it("opens Run migration plan for the selected applications from the toolbar kebab with the keyboard", async () => {
    const user = userEvent.setup();
    await renderTable();
    await user.click(
      within(
        screen.getByRole("row", { name: /Customer Management/ })
      ).getByRole("checkbox")
    );
    await chooseFromMenu(
      user,
      screen.getByRole("button", { name: "Application actions" }),
      "agentic.execution.startMigration"
    );
    expect(mockState.open).toHaveBeenCalledWith([
      { id: 1, name: "Customer Management" },
    ]);
  });

  it("offers no Manage skills without the skill write scope", async () => {
    mockState.canManageSkills = false;
    const user = userEvent.setup();
    await renderTable();
    await openRowActions(user);
    expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("menuitem", {
        name: "agentic.skill.manageSkills.title",
      })
    ).not.toBeInTheDocument();
  });
});

describe("ApplicationsTable alerts", () => {
  const saved = mockState.migration;
  afterEach(() => {
    mockState.migration = saved;
  });

  it("titles the action required alert as an h2, right under the page's h1", async () => {
    mockState.migration = { ...saved, intervention: "actionRequired" };
    await renderTable();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /agentic\.execution\.needAction/,
      })
    ).toBeInTheDocument();
  });
});

describe("ApplicationsTable migration plan filter", () => {
  const filteredBy = (planId: string) =>
    `/applications?${new URLSearchParams({
      filters:
        serializeFilterUrlParams({ migrationPlan: [planId] }).filters ?? "",
    })}`;
  const javaEE = { id: 1, name: "Java EE Application" };

  beforeEach(() => {
    // Two target profiles with a plan: no default plan.
    mockState.migration = {
      configured: true,
      intervention: "none",
      stages: [],
      preflight: "ready",
      migrationPaths: [
        {
          archetype: javaEE,
          targetProfile: { id: 11, name: "Quarkus 3.x" },
          plan: { id: "1", name: "Java EE to Quarkus" },
        },
        {
          archetype: javaEE,
          targetProfile: { id: 12, name: "OpenJDK 21 on OpenShift" },
          plan: { id: "3", name: "Java lift and shift" },
        },
      ],
    };
  });

  afterEach(() => {
    mockState.other = undefined;
    window.history.replaceState({}, "", "/");
  });

  it.each(["1", "3"])(
    "matches an application when any of its target profiles uses plan %s",
    async (planId) => {
      // Another application on plan 5 only, so plan 5 is an option too.
      mockState.other = {
        name: "Billing",
        migration: {
          configured: true,
          intervention: "none",
          stages: [],
          plan: { id: "5", name: "Legacy Java to RHEL" },
          migrationPaths: [
            {
              archetype: { id: 3, name: "Legacy Java Application" },
              targetProfile: { id: 31, name: "Java 17 on OpenShift" },
              plan: { id: "5", name: "Legacy Java to RHEL" },
            },
          ],
        },
      };
      // The URL params hook reads the document's location when it writes.
      window.history.replaceState({}, "", filteredBy(planId));
      await renderTable(filteredBy(planId));
      expect(
        await screen.findByRole("row", { name: /Customer Management/ })
      ).toBeInTheDocument();
      expect(screen.queryByRole("row", { name: /Billing/ })).toBeNull();
    }
  );
});
