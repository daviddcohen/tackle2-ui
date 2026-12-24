jest.unmock("react-router");

import userEvent from "@testing-library/user-event";
import type { JsonBodyType } from "msw";
import { HttpResponse, http } from "msw/http";
import { BrowserRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import { Application, TaskDashboard } from "@app/api/models";
import { Notifications } from "@app/components/Notifications";
import { NotificationsProvider } from "@app/components/NotificationsContext";
import {
  agenticSkillsWriteScopes,
  agenticWorkflowRunsCreateScopes,
  applicationsWriteScopes,
  assessmentWriteScopes,
  dependenciesWriteScopes,
  reviewsWriteScopes,
  tasksWriteScopes,
} from "@app/scopes";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import ApplicationDetail from "../application-detail/application-detail";
import { ApplicationsTable } from "../applications-table/applications-table";

/*
 * The inventory's row menu and the details page's Actions menu: what they
 * offer, and what the Hub gets for the actions that ask first.
 */

const mockState: { isAgenticEnabled: boolean; deniedScopes: string[] } = {
  isAgenticEnabled: true,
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
jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  get isAgenticEnabled() {
    return mockState.isAgenticEnabled;
  },
}));
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    !scopes.some((scope) => mockState.deniedScopes.includes(scope)),
}));
// This tab is not the subject and pulls in ESM-only modules.
jest.mock("../application-detail-drawer/tab-details-content", () => ({
  TabDetailsContent: () => null,
}));

/** With an assessment, a review and a repository, so every item is offered. */
const CUSTOMERS: Application = {
  id: 1,
  name: "Customer Management",
  migrationWave: null,
  tags: [],
  archetypes: [],
  assessments: [
    { id: 4, name: "Legacy Pathfinder" },
    { id: 6, name: "Cloud readiness" },
  ],
  review: { id: 5, name: "Customer Management" },
  repository: { kind: "git", url: "https://git.example.com/customers" },
  identities: [{ id: 3, name: "Git token", role: "source" }],
};
const ORDERS: Application = {
  id: 2,
  name: "Order Service",
  migrationWave: null,
  tags: [],
  archetypes: [],
};
const BILLING: Application = { ...ORDERS, id: 3, name: "Billing" };

const analysisOf = (
  id: number,
  { id: applicationId, name }: Application,
  state: TaskDashboard["state"] = "Running"
): TaskDashboard => ({
  id,
  name: `analysis-${id}`,
  kind: "analyzer",
  state,
  application: { id: applicationId, name },
  createUser: "admin",
  updateUser: "",
  createTime: "2026-12-08T10:05:00Z",
});

const EVERY_WRITE = [
  ...agenticSkillsWriteScopes,
  ...agenticWorkflowRunsCreateScopes,
  ...applicationsWriteScopes,
  ...assessmentWriteScopes,
  ...dependenciesWriteScopes,
  ...reviewsWriteScopes,
  ...tasksWriteScopes,
];

/** Every request to the Hub's agentic routes. */
let agenticReads: string[] = [];
/** Every write, in order. */
let writes: { request: string; body?: unknown }[] = [];

/**
 * A Hub with these answers, and no other data. It takes each write, or
 * refuses it with `reason`, once `held` lets it.
 */
const stubHub = ({
  reads = {},
  reason,
  held,
}: {
  reads?: Record<string, JsonBodyType>;
  reason?: string;
  held?: Promise<void>;
} = {}) => {
  const answers: Record<string, JsonBodyType> = {
    "/hub/applications": [CUSTOMERS],
    "/hub/applications/1": CUSTOMERS,
    "/hub/tasks/report/dashboard": [analysisOf(7, CUSTOMERS)],
    ...reads,
  };
  server.use(
    http.get("/hub/*", ({ request }) => {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith("/hub/agentic/")) agenticReads.push(pathname);
      return HttpResponse.json(answers[pathname] ?? []);
    }),
    ...[http.delete, http.put].map((method) =>
      method("/hub/*", async ({ request }) => {
        const { pathname, search } = new URL(request.url);
        const body = await request.text();
        writes.push({
          request: `${request.method} ${decodeURIComponent(pathname + search)}`,
          ...(body !== "" && { body: JSON.parse(body) }),
        });
        await held;
        return reason != null
          ? HttpResponse.json({ error: reason }, { status: 409 })
          : new HttpResponse(null, { status: 204 });
      })
    )
  );
};

const renderAt = (path: string) => {
  // The table's URL state writes from the document's location, so the test
  // routes on it.
  window.history.replaceState(null, "", path);
  render(
    <NotificationsProvider>
      <Notifications />
      <BrowserRouter>
        <Routes>
          <Route path={DevPaths.applications} element={<ApplicationsTable />} />
          <Route
            path={DevPaths.applicationDetails}
            element={<ApplicationDetail />}
          />
        </Routes>
      </BrowserRouter>
    </NotificationsProvider>
  );
};

const openRowMenu = async () => {
  renderAt("/applications");
  const row = await screen.findByRole("row", { name: /Customer Management/ });
  const toggle = within(row).getByRole("button", { name: "Row actions" });
  await userEvent.click(toggle);
  return toggle;
};

const openDetailsMenu = async () => {
  renderAt("/applications/1");
  const toggle = await screen.findByRole("button", { name: "Actions" });
  await userEvent.click(toggle);
  return toggle;
};

/** Selects every application and opens the toolbar's menu. */
const openToolbarMenu = async () => {
  renderAt("/applications");
  await screen.findByRole("row", { name: /Order Service/ });
  await userEvent.click(screen.getByRole("checkbox", { name: /Select page/ }));
  await userEvent.click(
    screen.getByRole("button", { name: "Application actions" })
  );
};

const choose = async (item: string) => {
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
  return screen.findByRole("dialog");
};

const press = (dialog: HTMLElement, name: string) =>
  userEvent.click(within(dialog).getByRole("button", { name }));

const menuItems = () =>
  screen.getAllByRole("menuitem").map((item) => item.textContent);

/** The notification titled `title`. */
const notification = async (title: string) =>
  (await screen.findByText(title)).closest("li") as HTMLElement;

beforeEach(() => {
  mockState.isAgenticEnabled = true;
  mockState.deniedScopes = [];
  agenticReads = [];
  writes = [];
});

describe("The application menus", () => {
  const items = [
    "Assess",
    "Discard assessment(s)",
    "Review",
    "Discard review",
    "Manage dependencies",
    "Manage credentials",
    "Manage skills",
    "Analysis details",
    "Cancel analysis",
    "Retrieve configurations",
    "Generate assets",
    "Delete",
  ];
  const otherItems = items.filter((item) => item !== "Manage skills");

  it.each([
    ["the inventory's row", openRowMenu, "Run migration plan"],
    ["the details page", openDetailsMenu, "Edit"],
  ])("offer the same actions from %s", async (_page, openMenu, first) => {
    stubHub();
    await openMenu();
    await waitFor(() => expect(menuItems()).toEqual([first, ...items]));
  });

  it("leave the inventory without agentic items when the agentic API is off", async () => {
    mockState.isAgenticEnabled = false;
    stubHub();
    await openRowMenu();
    await waitFor(() => expect(menuItems()).toEqual(otherItems));
    expect(
      screen.queryByRole("columnheader", { name: "Migration" })
    ).toBeNull();
    expect(agenticReads).toEqual([]);
  });

  it("leave the details page without agentic items when the agentic API is off", async () => {
    mockState.isAgenticEnabled = false;
    stubHub();
    await openDetailsMenu();
    await waitFor(() => expect(menuItems()).toEqual(["Edit", ...otherItems]));
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Details",
      "Tags",
      "Reports",
      "Review",
      "Tasks",
      "Platform",
    ]);
    expect(agenticReads).toEqual([]);
  });

  it("offer only what a user who may change nothing can do", async () => {
    mockState.deniedScopes = EVERY_WRITE;
    stubHub();
    await openRowMenu();
    await waitFor(() => expect(menuItems()).toEqual(["Analysis details"]));
  });

  it("have no button on the details page when they would be empty", async () => {
    mockState.deniedScopes = EVERY_WRITE;
    stubHub({ reads: { "/hub/tasks/report/dashboard": [] } });
    renderAt("/applications/1");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Customer Management",
      })
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
  });
});

describe("Application actions that ask first", () => {
  it.each([
    {
      item: "Discard assessment(s)",
      asks: "Discard assessment?",
      confirm: "Continue",
      sends: [
        { request: "DELETE /hub/assessments/4" },
        { request: "DELETE /hub/assessments/6" },
      ],
      done: "Success! Assessment discarded for Customer Management.",
    },
    {
      item: "Discard review",
      asks: "Discard review?",
      confirm: "Continue",
      sends: [{ request: "DELETE /hub/reviews/5" }],
      done: "Success! Review discarded for Customer Management.",
    },
    {
      item: "Cancel analysis",
      asks: 'Cancel analysis "Customer Management"?',
      confirm: "Cancel analysis",
      sends: [{ request: "PUT /hub/tasks/7/cancel" }],
      done: "Canceled",
    },
  ])(
    "$item sends its request after the confirm and says it is done",
    async ({ item, asks, confirm, sends, done }) => {
      stubHub();
      await openRowMenu();
      const dialog = await choose(item);
      expect(dialog).toHaveTextContent(asks);
      expect(writes).toEqual([]);
      await press(dialog, confirm);
      expect(await screen.findByText(done)).toBeVisible();
      expect(writes).toEqual(sends);
    }
  );

  it("Delete on the details page sends one request and opens the inventory", async () => {
    let answer = () => {};
    stubHub({ held: new Promise((resolve) => (answer = resolve)) });
    await openDetailsMenu();
    const dialog = await choose("Delete");
    expect(dialog).toHaveTextContent(
      'Delete application "Customer Management"?'
    );
    await press(dialog, "Delete");
    await waitFor(() => expect(writes).toHaveLength(1));
    await press(dialog, "Delete");
    answer();
    await notification("Application Customer Management successfully deleted.");
    expect(writes).toEqual([
      { request: "DELETE /hub/applications", body: [1] },
    ]);
    expect(window.location.pathname).toBe("/applications");
  });

  it("says the Hub's reason when it refuses, and keeps the application", async () => {
    stubHub({ reason: "The application is in use." });
    await openDetailsMenu();
    await press(await choose("Delete"), "Delete");
    expect(await notification("The application is in use.")).toHaveTextContent(
      "Danger alert:"
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Customer Management",
      })
    ).toBeVisible();
  });

  it("does not say an assessment is discarded when the Hub refuses it", async () => {
    stubHub({ reason: "It is in use." });
    await openRowMenu();
    await press(await choose("Discard assessment(s)"), "Continue");
    await notification("It is in use.");
    expect(screen.queryByText(/Assessment discarded/)).toBeNull();
  });

  it("sends nothing when the dialog is dismissed, and gives the menu focus back", async () => {
    stubHub();
    const toggle = await openRowMenu();
    await press(await choose("Delete"), "Cancel");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toggle).toHaveFocus();
    expect(writes).toEqual([]);
  });

  it("deletes the selected applications", async () => {
    stubHub({ reads: { "/hub/applications": [CUSTOMERS, ORDERS] } });
    await openToolbarMenu();
    await press(await choose("Delete"), "Delete");
    await notification("2 application(s) successfully deleted.");
    expect(writes).toEqual([
      { request: "DELETE /hub/applications", body: [1, 2] },
    ]);
  });

  it("cancels only the selected analyses that still run", async () => {
    stubHub({
      reads: {
        "/hub/applications": [CUSTOMERS, ORDERS, BILLING],
        "/hub/tasks/report/dashboard": [
          analysisOf(7, CUSTOMERS),
          analysisOf(8, ORDERS),
          analysisOf(9, BILLING, "Succeeded"),
        ],
      },
    });
    await openToolbarMenu();
    await press(await choose("Cancel analysis"), "Cancel tasks");
    expect(await notification("Tasks")).toHaveTextContent("Canceled");
    expect(writes).toEqual([
      { request: "PUT /hub/tasks/cancel?filter=id:(7|8)" },
    ]);
  });

  it("Assess asks before it overrides an archetype's assessment", async () => {
    const archetype = { id: 9, name: "Java EE", assessed: true };
    stubHub({
      reads: {
        "/hub/applications": [
          {
            ...CUSTOMERS,
            archetypes: [{ id: 9, name: "Java EE" }],
            assessments: [],
          },
        ],
        "/hub/archetypes": [archetype],
        "/hub/assessments": [
          { id: 8, name: "Java EE", required: true, archetype, sections: [] },
        ],
      },
    });
    await openRowMenu();
    expect(await choose("Assess")).toHaveTextContent(
      "override the inherited archetype assessment(s)?"
    );
    expect(window.location.pathname).toBe("/applications");
  });
});
