import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { BrowserRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import type { ApplicationMigrationView } from "@app/agentic";
import type { Application } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  agenticSkillsWriteScopes,
  agenticWorkflowRunsReadScopes,
} from "@app/scopes";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  act,
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import ApplicationDetail from "./application-detail";

/*
 * The application page: Manage skills and the agentic tabs, how it says an
 * application is missing, and what stays when someone else deletes it.
 */

const mockState: { deniedScopes: string[] } = { deniedScopes: [] };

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
// Not the subject, and it pulls in ESM-only modules.
jest.mock("../application-detail-drawer/tab-details-content", () => ({
  TabDetailsContent: () => null,
}));

const application: Application = {
  id: 1,
  name: "Customer Management",
  description: "Orders",
  migrationWave: null,
  tags: [],
  archetypes: [],
  assessments: [],
  repository: { kind: "git", url: "https://github.com/konveyor/example.git" },
  identities: [{ id: 5, name: "Git token", role: "source" }],
};

const migration: ApplicationMigrationView = {
  configured: true,
  intervention: "none",
  stages: [],
  preflight: "ready",
};

/** The Hub's failure of the next reads of the application, if any. */
let failure: { status: number; error: string } | undefined;
let failedReads = 0;
const migrationReads = jest.fn();

const refuse = ({ status, error }: { status: number; error: string }) =>
  HttpResponse.json({ error }, { status });

const NOT_FOUND = { status: 404, error: "NotFound" };

const renderPage = (tab = "tags", id = "1") => {
  window.history.replaceState(null, "", `/applications/${id}?tab=${tab}`);
  server.use(
    http.get("/hub/applications/1", () => {
      if (failure == null) return HttpResponse.json(application);
      failedReads += 1;
      return refuse(failure);
    }),
    http.put("/hub/applications/1", () => refuse(NOT_FOUND)),
    // The page's other reads.
    http.get("/hub/*", () => HttpResponse.json([]))
  );
  stubAgentic(server, {
    applicationMigrations: () => {
      migrationReads();
      return { 1: migration };
    },
    skills: [],
    plans: [],
    planRuns: [],
  });
  const notifications = createMockNotifications();
  render(
    <NotificationsContext.Provider value={notifications}>
      <BrowserRouter>
        <Routes>
          <Route
            path={DevPaths.applicationDetails}
            element={<ApplicationDetail />}
          />
        </Routes>
      </BrowserRouter>
    </NotificationsContext.Provider>
  );
  return notifications;
};

const pageTitle = () =>
  screen.findByRole("heading", { level: 1, name: "Customer Management" });

const notFound = () =>
  screen.queryByRole("heading", { name: "Application not found" });

/** The page reads the application again, and the Hub answers `answer`. */
const readAgain = async (answer: typeof failure) => {
  failure = answer;
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(failedReads).toBeGreaterThan(0));
  await act(async () => {});
};

const openActions = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Actions" }));
  await screen.findByRole("menuitem", { name: "Delete" });
};

const chooseAction = async (name: string) => {
  await openActions();
  await userEvent.click(screen.getByRole("menuitem", { name }));
  return screen.findByRole("dialog");
};

beforeEach(() => {
  mockState.deniedScopes = [];
  failure = undefined;
  failedReads = 0;
  migrationReads.mockClear();
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("ApplicationDetail", () => {
  it("opens Manage skills for the application", async () => {
    renderPage();
    expect(await chooseAction("Manage skills")).toHaveAccessibleName(
      /Customer Management/
    );
  });

  it("offers no Manage skills without the skill write scope", async () => {
    mockState.deniedScopes = agenticSkillsWriteScopes;
    renderPage("skills");
    expect(
      await screen.findByRole("heading", { level: 2, name: "Skills" })
    ).toBeVisible();
    await openActions();
    expect(screen.queryByText(/Manage skills/)).toBeNull();
  });

  it("offers no skills on a Hub that keeps none for applications", async () => {
    withCapabilities({ hubScopeSkills: false });
    renderPage("skills");
    // The link opens the first tab instead.
    expect(
      await screen.findByRole("tab", { name: "Details", selected: true })
    ).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Skills" })).toBeNull();
    await openActions();
    expect(screen.queryByText(/Manage skills/)).toBeNull();
  });

  it("has no Migration or Plan runs tab for a user who cannot read plan runs", async () => {
    mockState.deniedScopes = agenticWorkflowRunsReadScopes;
    renderPage("migration");
    expect(
      await screen.findByRole("tab", { name: "Details", selected: true })
    ).toBeVisible();
    expect(
      screen.queryByRole("tab", { name: /Migration|Plan runs/ })
    ).toBeNull();
    expect(migrationReads).not.toHaveBeenCalled();
  });

  it("says a missing application is not found, with a way back", async () => {
    failure = NOT_FOUND;
    renderPage();
    await userEvent.click(
      await screen.findByRole("button", { name: /application inventory/i })
    );
    expect(window.location.pathname).toBe("/applications");
  });

  it("does not say not found when the Hub fails", async () => {
    failure = { status: 500, error: "database is locked" };
    renderPage();
    expect(
      await screen.findByRole("heading", { name: "Unable to connect" })
    ).toBeVisible();
    expect(notFound()).toBeNull();
  });

  it("opens the inventory for a path that is no application id", () => {
    renderPage("tags", "analysis-tab");
    expect(window.location.pathname).toBe("/applications");
  });

  it("keeps the page through a failed refresh, and says so", async () => {
    renderPage();
    await pageTitle();
    await readAgain({ status: 500, error: "database is locked" });
    expect(await screen.findByText("database is locked")).toBeVisible();
    expect(await pageTitle()).toBeVisible();
  });
});

describe("ApplicationDetail, deleted elsewhere", () => {
  it("keeps what was typed in Edit, through a save that fails", async () => {
    const notifications = renderPage();
    const dialog = await chooseAction("Edit");
    const description = await within(dialog).findByDisplayValue("Orders");
    await userEvent.type(description, " typed");
    await readAgain(NOT_FOUND);
    expect(description).toHaveValue("Orders typed");

    const save = within(dialog).getByRole("button", { name: "submit" });
    // Leaving the field validates it, and Save is off meanwhile.
    act(() => save.focus());
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "NotFound",
        variant: "danger",
      })
    );
    expect(description).toBeInTheDocument();
    expect(description).toHaveValue("Orders typed");

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(notFound()).toBeInTheDocument());
  });

  it.each(["Manage credentials", "Manage skills"])(
    "keeps an open %s",
    async (action) => {
      renderPage();
      const dialog = await chooseAction(action);
      await readAgain(NOT_FOUND);
      expect(dialog).toBeInTheDocument();
      expect(notFound()).toBeNull();
    }
  );

  it.each(["migration", "plan-runs"])(
    "keeps an open Run migration plan of the %s tab",
    async (tab) => {
      renderPage(tab);
      await userEvent.click(
        await screen.findByRole("button", { name: "Run migration plan" })
      );
      const dialog = await screen.findByRole("dialog");
      await readAgain(NOT_FOUND);
      expect(dialog).toBeInTheDocument();
      expect(notFound()).toBeNull();
    }
  );

  it("says not found over a confirmation, which holds nothing typed", async () => {
    renderPage();
    await chooseAction("Delete");
    await readAgain(NOT_FOUND);
    await waitFor(() => expect(notFound()).toBeInTheDocument());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("never says not found for the user's own delete", async () => {
    renderPage();
    let answerDelete = () => {};
    const deletes = jest.fn();
    server.use(
      http.delete("/hub/applications", async ({ request }) => {
        deletes(await request.json());
        await new Promise<void>((resolve) => (answerDelete = resolve));
        return new HttpResponse(null, { status: 204 });
      })
    );
    const dialog = await chooseAction("Delete");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Delete" })
    );
    await waitFor(() => expect(deletes).toHaveBeenCalledWith([1]));
    // A read answers 404 before the delete itself is answered.
    await readAgain(NOT_FOUND);
    expect(notFound()).toBeNull();
    answerDelete();
    await waitFor(() => expect(window.location.pathname).toBe("/applications"));
    expect(notFound()).toBeNull();
  });
});
