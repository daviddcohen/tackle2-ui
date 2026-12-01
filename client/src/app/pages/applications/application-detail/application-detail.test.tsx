jest.unmock("react-router-dom");

import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { ApplicationMigrationMap, Skill } from "@app/agentic";
import { Application } from "@app/api/models";
import {
  agenticSkillsWriteScopes,
  agenticWorkflowRunsReadScopes,
} from "@app/scopes";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { createLocationProbe } from "@app/test-config/location-probe";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { DecoratedApplication } from "../useDecoratedApplications";

import ApplicationDetail from "./application-detail";

/*
 * Manage skills on the application page (the Actions menu item and the
 * Skills tab button open one modal), and how the page loads, fails and
 * says an application is missing. Hub and agentic reads are stubbed.
 */

const mockState: {
  canManageSkills: boolean;
  canReadRuns: boolean;
  requestedIds: (number | undefined)[];
  fetch: {
    application?: Application;
    isFetching: boolean;
    fetchError: unknown;
  };
} = {
  canManageSkills: true,
  canReadRuns: true,
  requestedIds: [],
  fetch: { isFetching: false, fetchError: null },
};

jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    scopes === agenticSkillsWriteScopes
      ? mockState.canManageSkills
      : scopes === agenticWorkflowRunsReadScopes
        ? mockState.canReadRuns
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

// The upstream tabs are not the subject and pull in ESM-only modules.
jest.mock("../application-detail-drawer/tab-details-content", () => ({
  TabDetailsContent: () => null,
}));

jest.mock("@app/queries/applications", () => ({
  ...jest.requireActual("@app/queries/applications"),
  useFetchApplicationById: (id?: number) => {
    mockState.requestedIds.push(id);
    return mockState.fetch;
  },
}));

jest.mock("@app/queries/tasks", () => ({
  ...jest.requireActual("@app/queries/tasks"),
  useFetchTaskDashboard: () => ({ tasks: [] }),
}));

jest.mock("../useDecoratedApplications", () => ({
  ...jest.requireActual("../useDecoratedApplications"),
  useDecoratedApplications: (applications: Application[]) => ({
    applications: applications.length > 0 ? [mockApplication] : [],
  }),
}));

const migrations: ApplicationMigrationMap = {
  1: {
    configured: true,
    intervention: "none",
    stages: [],
    plan: { id: "1", name: "Java EE to Quarkus" },
  },
};

const skills: Skill[] = [
  {
    id: "3",
    name: "Jakarta EE namespace migration",
    description: "",
    sourceType: "inline",
    associations: [],
  },
];

const MANAGE = "agentic.skill.manageSkills.title";
const MANAGE_TITLE = "agentic.skill.manageSkills.titleFor";

const renderPage = (entry = "/applications/1?tab=skills") => {
  const probe = createLocationProbe();
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path={DevPaths.applicationDetails}
          element={<ApplicationDetail />}
        />
      </Routes>
      <probe.LocationProbe />
    </MemoryRouter>
  );
  return probe;
};

const openActions = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "terms.actions" }));

beforeEach(() => {
  stubAgentic(server, {
    applicationMigrations: migrations,
    skills,
    planRuns: [],
  });
  mockState.canManageSkills = true;
  mockState.canReadRuns = true;
  mockState.requestedIds = [];
  mockState.fetch = {
    application: mockApplicationBase,
    isFetching: false,
    fetchError: null,
  };
});

const axiosError = (status: number) =>
  new AxiosError("Request failed", String(status), undefined, undefined, {
    status,
    statusText: "",
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { message: `Status ${status}` },
  });

describe("ApplicationDetail Manage skills", () => {
  it("offers Manage skills after Manage credentials in the Actions menu", async () => {
    const user = userEvent.setup();
    renderPage();
    await openActions(user);
    const items = screen
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    expect(items.indexOf(MANAGE)).toBe(
      items.indexOf("actions.manageCredentials") + 1
    );
    await user.click(screen.getByRole("menuitem", { name: MANAGE }));
    expect(
      await screen.findByRole("dialog", { name: MANAGE_TITLE })
    ).toBeInTheDocument();
  });

  it("opens the same modal from the Skills tab", async () => {
    const user = userEvent.setup();
    renderPage();
    // The group's button is named after the application (its aria-label).
    await user.click(await screen.findByRole("button", { name: MANAGE_TITLE }));
    expect(screen.getAllByRole("dialog", { name: MANAGE_TITLE })).toHaveLength(
      1
    );
  });

  it("opens Manage skills from the Actions menu with the keyboard and returns focus to the toggle", async () => {
    const user = userEvent.setup();
    renderPage("/applications/1?tab=details");
    const toggle = await screen.findByRole("button", {
      name: "terms.actions",
    });
    await chooseFromMenu(user, toggle, MANAGE);
    await screen.findByRole("dialog", { name: MANAGE_TITLE });
    await user.keyboard("{Escape}");
    // A modal that fades out returns focus once it is gone.
    await waitFor(() => expect(toggle).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("has no Skills tab and no Manage skills where the server keeps no application skills", async () => {
    withCapabilities({ hubScopeSkills: false });
    const user = userEvent.setup();
    renderPage("/applications/1?tab=skills");
    // The link falls back to the first tab.
    expect(
      await screen.findByRole("tab", { name: "terms.details", selected: true })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "agentic.applicationDetail.tabSkills" })
    ).toBeNull();
    expect(
      screen.getByRole("tab", { name: "agentic.applicationDetail.tabPlanRuns" })
    ).toBeInTheDocument();
    await openActions(user);
    expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(0);
    expect(screen.queryByRole("menuitem", { name: MANAGE })).toBeNull();
  });

  it("offers Manage skills nowhere without the skill write scope", async () => {
    mockState.canManageSkills = false;
    const user = userEvent.setup();
    renderPage();
    expect(
      await screen.findByRole("heading", {
        name: "agentic.attachedSkills.application",
      })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: MANAGE })).toBeNull();
    expect(screen.queryByRole("button", { name: MANAGE_TITLE })).toBeNull();
    await openActions(user);
    expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(0);
    expect(screen.queryByRole("menuitem", { name: MANAGE })).toBeNull();
  });
});

describe("ApplicationDetail states", () => {
  it("shows the shared loading page until the application is there", () => {
    mockState.fetch = { isFetching: true, fetchError: null };
    renderPage();
    expect(screen.getByText("terms.loading")).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).toBeNull();
    // The trail keeps its place, with the noun as its leaf.
    expect(screen.getByText("sidebar.applicationInventory")).toBeVisible();
  });

  it("says a missing application is not found, with a way back", async () => {
    const user = userEvent.setup();
    mockState.fetch = { isFetching: false, fetchError: axiosError(404) };
    const probe = renderPage();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "message.applicationNotFound",
      })
    ).toBeVisible();
    expect(screen.getByText("message.applicationNotFoundBody")).toBeVisible();
    expect(screen.queryByRole("tablist")).toBeNull();
    await user.click(
      screen.getByRole("button", {
        name: "actions.backToApplicationInventory",
      })
    );
    expect(probe.location().pathname).toBe(DevPaths.applications);
  });

  it("says an id that can never exist is not found, without asking for it", () => {
    mockState.fetch = { isFetching: false, fetchError: null };
    renderPage("/applications/99999999999999999999");
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "message.applicationNotFound",
      })
    ).toBeVisible();
    expect(mockState.requestedIds.every((id) => id === undefined)).toBe(true);
  });

  it("sends an id that is not a number to the inventory, keeping the query", () => {
    const probe = renderPage("/applications/analysis-tab?keep=1");
    expect(probe.location().pathname).toBe(DevPaths.applications);
    expect(probe.location().search).toBe("?keep=1");
    expect(mockState.requestedIds).toEqual([]);
  });

  it("shows the shared error when the application cannot be read", () => {
    mockState.fetch = { isFetching: false, fetchError: axiosError(500) };
    renderPage();
    expect(
      screen.getByRole("heading", { name: "message.unableToConnect" })
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", {
        name: "message.applicationNotFound",
      })
    ).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByText("sidebar.applicationInventory")).toBeVisible();
  });

  it("says a failed refresh first in the open tab, titled h2 under the h1", () => {
    mockState.fetch = {
      application: mockApplicationBase,
      isFetching: false,
      fetchError: axiosError(500),
    };
    renderPage("/applications/1?tab=migration");
    const title = screen.getByRole("heading", {
      level: 1,
      name: "Customer Management",
    });
    const alertTitle = screen.getByRole("heading", {
      level: 2,
      name: /message\.applicationLoadError/,
    });
    const panel = screen.getByRole("tabpanel");
    expect(panel).toContainElement(alertTitle);
    // Its own section, first in the panel.
    const section = alertTitle.closest(".pf-v6-c-page__main-section");
    expect(section).toBe(panel.firstElementChild);
    expect(
      title.compareDocumentPosition(alertTitle) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("has no Migration or Plan runs tab for a user who cannot read plan runs", async () => {
    mockState.canReadRuns = false;
    const migrationReads = jest.fn();
    stubAgentic(server, {
      applicationMigrations: () => {
        migrationReads();
        return migrations;
      },
    });
    renderPage("/applications/1?tab=migration");
    // The link falls back to the first tab.
    expect(
      await screen.findByRole("tab", { name: "terms.details", selected: true })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "agentic.execution.detailsTab" })
    ).toBeNull();
    expect(
      screen.queryByRole("tab", {
        name: "agentic.applicationDetail.tabPlanRuns",
      })
    ).toBeNull();
    // Skills does not read runs.
    expect(
      screen.getByRole("tab", { name: "agentic.applicationDetail.tabSkills" })
    ).toBeInTheDocument();
    expect(migrationReads).not.toHaveBeenCalled();
  });

  it("pairs every tab with a panel it names and controls", () => {
    renderPage("/applications/1?tab=plan-runs");
    for (const tab of screen.getAllByRole("tab")) {
      const panel = document.getElementById(
        tab.getAttribute("aria-controls") ?? ""
      );
      expect(panel).not.toBeNull();
      expect(panel).toHaveAttribute("aria-labelledby", tab.id);
    }
    expect(
      screen.getByRole("tabpanel", {
        name: "agentic.applicationDetail.tabPlanRuns",
      })
    ).toBeVisible();
  });
});
