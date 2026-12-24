import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { BrowserRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import { MigrationPlan, Skill } from "@app/agentic";
import { Archetype } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  agenticSkillsWriteScopes,
  agenticWorkflowsReadScopes,
  archetypesWriteScopes,
} from "@app/scopes";
import {
  type AgenticFixtures,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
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

import TargetProfilesPage from "../target-profiles-page";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

let mockIsAgenticEnabled = true;
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  get isAgenticEnabled() {
    return mockIsAgenticEnabled;
  },
}));

let mockHasScopes: (scopes: string[]) => boolean;
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) => mockHasScopes(scopes),
}));

const quarkus = {
  id: 11,
  name: "Quarkus 3.x",
  generators: [{ id: 2, name: "OpenShift manifests" }],
  analysisProfile: { id: 1, name: "Java EE rules" },
};
const liftAndShift = { id: 12, name: "Lift and shift", generators: [] };
const archetype: Archetype = {
  id: 1,
  name: "Java EE Application",
  description: "",
  comments: "",
  tags: [],
  criteria: [],
  profiles: [liftAndShift, quarkus],
};

const quarkusPlan: MigrationPlan = {
  id: "1",
  name: "Java EE to Quarkus",
  description: "",
  stages: [],
  migrationPaths: [
    {
      archetype: { id: 1, name: "Java EE Application" },
      targetProfile: { id: 11, name: "Quarkus 3.x" },
    },
  ],
};
const otherPlan: MigrationPlan = {
  ...quarkusPlan,
  id: "3",
  name: "Replatform",
  migrationPaths: [],
};

const skill = (id: string, name: string, profileId: number): Skill => ({
  id,
  name,
  description: "",
  sourceType: "inline",
  associations: [
    { scope: "targetProfile", resource: { id: profileId, name: "" } },
  ],
});

/** What the Hub has; a save changes it, a test can too. */
let inHub: Archetype | undefined;
const saved = jest.fn();

const serveAgentic = (fixtures: Partial<AgenticFixtures> = {}) =>
  stubAgentic(server, {
    plans: [quarkusPlan, otherPlan],
    skills: [
      skill("4", "Quarkus best practices", 11),
      // Its own id is the other profile's.
      skill("11", "Containerization standards", 12),
    ],
    ...fixtures,
  });

beforeEach(() => {
  mockIsAgenticEnabled = true;
  mockHasScopes = () => true;
  inHub = archetype;
  saved.mockClear();
  serveAgentic();
  server.use(
    http.get("/hub/archetypes/:id", () =>
      inHub
        ? HttpResponse.json(inHub)
        : HttpResponse.json({ error: "NotFound" }, { status: 404 })
    ),
    http.put("/hub/archetypes/1", async ({ request }) => {
      if (!inHub) {
        return HttpResponse.json({ error: "NotFound" }, { status: 404 });
      }
      inHub = (await request.json()) as Archetype;
      saved(inHub.profiles);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get("/hub/generators", () =>
      HttpResponse.json([
        { id: 1, name: "Container build assets" },
        { id: 2, name: "OpenShift manifests" },
      ])
    ),
    http.get("/hub/analysis/profiles", () => HttpResponse.json([]))
  );
});

const renderPage = (searchAndHash = "") => {
  window.history.replaceState(
    null,
    "",
    `/archetypes/1/target-profiles${searchAndHash}`
  );
  const notifications = createMockNotifications();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={notifications}>
        <BrowserRouter>
          <Routes>
            <Route
              path={DevPaths.archetypeTargetProfiles}
              element={<TargetProfilesPage />}
            />
          </Routes>
        </BrowserRouter>
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );
  return {
    notifications,
    /** The page's next poll. */
    readAgain: () =>
      act(async () => {
        await queryClient.refetchQueries();
        // The page hears of the answer in the next task.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }),
  };
};

const row = async (name: string) =>
  (await screen.findByRole("cell", { name })).closest("tr") as HTMLElement;

const columns = () =>
  screen.getAllByRole("columnheader").map((header) => header.textContent);

const kebab = async (profile: string) =>
  within(await row(profile)).getByRole("button", {
    name: `Actions for ${profile}`,
  });

const openKebab = async (profile: string) => {
  await userEvent.click(await kebab(profile));
  const items = await screen.findAllByRole("menuitem");
  return items.map((item) => item.textContent);
};

const openRowAction = async (profile: string, action: string) => {
  await userEvent.click(await kebab(profile));
  await userEvent.click(await screen.findByRole("menuitem", { name: action }));
  return screen.findByRole("dialog");
};

describe("TargetProfilesPage", () => {
  it("names the archetype in the title and the trail", async () => {
    renderPage();
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Target profiles for Java EE Application",
      })
    ).toBeInTheDocument();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      within(crumbs)
        .getAllByRole("listitem")
        .map((item) => item.textContent)
    ).toEqual(["Archetypes", "Java EE Application", "Target profiles"]);
    expect(
      within(crumbs).getByRole("link", { name: "Java EE Application" })
    ).toHaveAttribute("href", "/archetypes?ar%3AactiveItem=1");
  });

  it("says when the archetype is not found", async () => {
    inHub = undefined;
    renderPage();
    expect(
      await screen.findByRole("heading", { name: "Archetype not found" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Back to archetypes" })
    ).toBeInTheDocument();
  });

  it("does not call an archetype it cannot read missing", async () => {
    server.use(
      http.get(
        "/hub/archetypes/:id",
        () => new HttpResponse(null, { status: 500 })
      )
    );
    renderPage();
    expect(await screen.findByText("Unable to connect")).toBeInTheDocument();
    expect(screen.queryByText("Archetype not found")).toBeNull();
  });

  it("shows each profile's plan and skills with links", async () => {
    renderPage();
    const first = within(await row("Quarkus 3.x"));
    expect(columns()).toEqual([
      "Name",
      "Generators",
      "Analysis profile",
      "Migration plan",
      "Skills",
      "Row actions",
    ]);
    expect(first.getByText("OpenShift manifests")).toBeInTheDocument();
    expect(first.getByText("Java EE rules")).toBeInTheDocument();
    expect(
      first
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([
      ["Java EE to Quarkus", "/migration-plans/1"],
      ["Quarkus best practices", "/skills/4"],
    ]);

    const second = within(await row("Lift and shift"));
    expect(second.getByRole("cell", { name: "None" })).toBeInTheDocument();
    // Neither an analysis profile nor a plan.
    expect(second.getAllByText("Not assigned")).toHaveLength(2);
    expect(
      second.getByRole("link", { name: "Containerization standards" })
    ).toBeInTheDocument();
  });

  it("says plans and skills are unavailable until Try again reads them", async () => {
    serveAgentic({ plans: agenticError(403), skills: agenticError(403) });
    renderPage();
    const first = within(await row("Quarkus 3.x"));
    expect(await first.findAllByText("Unavailable")).toHaveLength(2);
    serveAgentic();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("link", { name: "Java EE to Quarkus" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Unavailable")).toBeNull();
  });

  it("does not say Not assigned when the plans' target profiles cannot be read", async () => {
    serveAgentic({
      plans: [quarkusPlan, otherPlan].map((plan) => ({
        ...plan,
        migrationPaths: undefined,
      })),
    });
    renderPage();
    const first = within(await row("Quarkus 3.x"));
    expect(await first.findByText("Unavailable")).toBeInTheDocument();
    expect(first.queryByText("Not assigned")).toBeNull();
    serveAgentic();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await first.findByRole("link", { name: "Java EE to Quarkus" })
    ).toBeInTheDocument();
  });

  it("blocks Delete and the plan action while plans cannot be read, not while skills cannot", async () => {
    serveAgentic({ plans: agenticError(403), skills: agenticError(403) });
    renderPage();
    const first = within(await row("Quarkus 3.x"));
    await first.findAllByText("Unavailable");
    await openKebab("Quarkus 3.x");
    const change = screen.getByRole("menuitem", {
      name: "Assign migration plan",
    });
    expect(change).toHaveAttribute("aria-disabled", "true");
    expect(change).toHaveAccessibleDescription(
      "Migration plans are not loaded yet."
    );
    const remove = screen.getByRole("menuitem", { name: "Delete" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    expect(remove).toHaveAccessibleDescription(
      "Usage could not be checked. Try again later."
    );

    serveAgentic({ skills: agenticError(403) });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("link", { name: "Java EE to Quarkus" });
    const readAgain = within(await row("Quarkus 3.x"));
    expect(readAgain.getByText("Unavailable")).toBeInTheDocument();
    await openKebab("Quarkus 3.x");
    expect(
      screen.getByRole("menuitem", { name: "Delete" })
    ).not.toHaveAttribute("aria-disabled", "true");
  });

  it("keeps the rows when a later read fails", async () => {
    const { readAgain } = renderPage();
    await screen.findByRole("link", { name: "Java EE to Quarkus" });
    const failed = jest.fn();
    serveAgentic({ plans: agenticError(403) });
    server.use(
      http.get("/hub/archetypes/:id", () => {
        failed();
        return new HttpResponse(null, { status: 500 });
      })
    );
    await readAgain();
    expect(failed).toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Java EE to Quarkus" })
    ).toBeInTheDocument();
  });

  it("offers Create target profile when there are none", async () => {
    inHub = { ...archetype, profiles: [] };
    renderPage();
    expect(
      await screen.findByRole("heading", { name: "No target profiles yet" })
    ).toBeInTheDocument();
    // In the toolbar and in the empty state.
    expect(
      screen.getAllByRole("button", { name: "Create target profile" })
    ).toHaveLength(2);
  });

  it("opens the page of the profile a link names, and focuses its row", async () => {
    inHub = {
      ...archetype,
      profiles: Array.from({ length: 12 }, (_, n) => ({
        id: 100 + n,
        name: `Profile ${n + 1}`,
        generators: [],
      })),
    };
    const answerSkills = stubAgenticPending(server, "skills");
    renderPage("#target-profile-111");
    // The archetype is there before the skills, and the rows wait for both.
    await screen.findByRole("heading", { name: /Java EE Application/ });
    answerSkills();
    const named = await row("Profile 12");
    expect(named).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(named).toHaveFocus());
    // Ten to a page.
    expect(await row("Profile 11")).not.toHaveAttribute("aria-selected");
    expect(screen.queryByRole("cell", { name: "Profile 10" })).toBeNull();

    // The link is followed once: a filter typed after it stays.
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Name filter" }),
      "Profile 3{Enter}"
    );
    expect(await row("Profile 3")).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "Profile 12" })).toBeNull();
  });

  it("keeps the user's filter when a page opened by a link is reloaded", async () => {
    const filter = encodeURIComponent(JSON.stringify({ name: ["Lift"] }));
    renderPage(`?atp:filters=${filter}#target-profile-11`);
    expect(await row("Lift and shift")).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "Quarkus 3.x" })).toBeNull();

    // Without the filter the profile shows, and the user stays where they are.
    const filterInput = screen.getByRole("searchbox", { name: "Name filter" });
    await userEvent.clear(filterInput);
    await userEvent.type(filterInput, "{Enter}");
    expect(await row("Quarkus 3.x")).toBeInTheDocument();
    expect(filterInput).toHaveFocus();
  });
});

describe("TargetProfilesPage row actions", () => {
  it("offers a change where something is assigned", async () => {
    renderPage();
    const toggle = await kebab("Quarkus 3.x");
    expect(await openKebab("Quarkus 3.x")).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Change migration plan",
      "Manage skills",
      "Delete",
    ]);
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Change analysis profile" })
    );
    expect(await screen.findByRole("dialog")).toHaveAccessibleName(
      "Change analysis profile for Quarkus 3.x"
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(toggle).toHaveFocus());
  });

  it("offers to assign where nothing is", async () => {
    renderPage();
    expect(await openKebab("Lift and shift")).toEqual([
      "Rename",
      "Manage generators",
      "Assign analysis profile",
      "Assign migration plan",
      "Manage skills",
      "Delete",
    ]);
  });

  it("offers only Manage skills without the archetype write scope", async () => {
    mockHasScopes = (scopes) => scopes !== archetypesWriteScopes;
    renderPage();
    expect(await openKebab("Quarkus 3.x")).toEqual(["Manage skills"]);
    expect(
      screen.queryByRole("button", { name: "Create target profile" })
    ).toBeNull();
  });

  it("offers a reader nothing to change", async () => {
    mockHasScopes = () => false;
    const { readAgain } = renderPage();
    await row("Quarkus 3.x");
    expect(screen.queryByRole("button", { name: /^Actions for / })).toBeNull();
    const create = { name: "Create target profile" };
    expect(screen.queryByRole("button", create)).toBeNull();

    inHub = { ...archetype, profiles: [] };
    await readAgain();
    expect(screen.getByText("No target profiles yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", create)).toBeNull();
  });

  it("offers no plans or skills to a user who may not read or change them", async () => {
    mockHasScopes = (scopes) =>
      scopes !== agenticWorkflowsReadScopes &&
      scopes !== agenticSkillsWriteScopes;
    serveAgentic({ plans: agenticError(403) });
    renderPage();
    expect(await openKebab("Quarkus 3.x")).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Delete",
    ]);
    expect(columns()).not.toContain("Migration plan");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Quarkus 3.x will be deleted. This action cannot be undone."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/migration plan/i)).toBeNull();
  });

  it.each([
    [
      "on a Hub that keeps neither plans nor skills for them",
      () =>
        withCapabilities({ targetProfilePlans: false, hubScopeSkills: false }),
    ],
    ["without the agentic UI", () => (mockIsAgenticEnabled = false)],
  ])("shows only the Hub's own fields %s", async (_, setUp) => {
    setUp();
    const requested = jest.fn(() => []);
    serveAgentic({ plans: requested, skills: requested });
    renderPage();
    await row("Quarkus 3.x");
    expect(columns()).toEqual([
      "Name",
      "Generators",
      "Analysis profile",
      "Row actions",
    ]);
    expect(await openKebab("Quarkus 3.x")).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Delete",
    ]);
    expect(requested).not.toHaveBeenCalled();
  });

  it("opens Manage skills for the profile, also when it is deleted meanwhile", async () => {
    const { readAgain } = renderPage();
    const dialog = await openRowAction("Quarkus 3.x", "Manage skills");
    expect(dialog).toHaveAccessibleName("Manage skills for Quarkus 3.x");
    expect(
      await within(dialog).findByRole("button", {
        name: "Remove Quarkus best practices",
      })
    ).toBeInTheDocument();

    inHub = { ...archetype, profiles: [liftAndShift] };
    await readAgain();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel" })
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Create target profile" })
      ).toHaveFocus()
    );
  });

  it("changes the profile's plan", async () => {
    const writes = recordAgenticWrites(server, "plans", {
      assign: defaultReply,
    });
    renderPage();
    const dialog = await openRowAction("Quarkus 3.x", "Change migration plan");
    const plan = within(dialog).getByRole("combobox", {
      name: "Migration plan",
    });
    expect(plan).toHaveDisplayValue("Java EE to Quarkus");
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    await userEvent.selectOptions(plan, "Replatform");
    await userEvent.click(save);
    await waitFor(() =>
      expect(writes.assign).toEqual([
        { archetypeId: 1, targetProfileId: 11, planId: "3" },
      ])
    );
  });

  it("shows the saved generators, and returns focus to the row", async () => {
    renderPage();
    const toggle = await kebab("Lift and shift");
    const dialog = await openRowAction("Lift and shift", "Manage generators");
    await userEvent.click(
      await within(dialog).findByText("Container build assets")
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Add selected" })
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      await within(await row("Lift and shift")).findByText(
        "Container build assets"
      )
    ).toBeInTheDocument();
    await waitFor(() => expect(toggle).toHaveFocus());
  });

  it("deletes the profile named, and keeps the other", async () => {
    const { notifications } = renderPage();
    const dialog = await openRowAction("Quarkus 3.x", "Delete");
    expect(
      within(dialog).getByText(
        "Quarkus 3.x will be deleted. New runs of Java EE to Quarkus no longer use it. This action cannot be undone."
      )
    ).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Delete" })
    );
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Target profile Quarkus 3.x deleted" })
      )
    );
    expect(saved.mock.calls).toEqual([[[liftAndShift]]]);
    await waitFor(() =>
      expect(screen.queryByRole("cell", { name: "Quarkus 3.x" })).toBeNull()
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Create target profile" })
      ).toHaveFocus()
    );
  });
});

describe("TargetProfilesPage when somebody else deletes", () => {
  const typeName = async (dialog: HTMLElement) => {
    const name = await within(dialog).findByRole("textbox", { name: /Name/ });
    await userEvent.clear(name);
    await userEvent.type(name, "Typed");
    return name;
  };

  it("the profile: Rename says so and saves nothing", async () => {
    const { notifications, readAgain } = renderPage();
    const dialog = await openRowAction("Lift and shift", "Rename");
    await typeName(dialog);
    inHub = { ...archetype, profiles: [quarkus] };
    await readAgain();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(notifications.pushNotification).toHaveBeenCalledWith({
      title: "Target profile Lift and shift no longer exists",
      variant: "danger",
    });
    expect(saved).not.toHaveBeenCalled();
  });

  const openCreate = async () => {
    await row("Lift and shift");
    await userEvent.click(
      screen.getByRole("button", { name: "Create target profile" })
    );
    return screen.findByRole("dialog");
  };

  it.each([
    ["Rename", () => openRowAction("Lift and shift", "Rename"), "Save"],
    ["Create", openCreate, "Create"],
  ])(
    "the archetype: %s keeps what was typed until it closes",
    async (_, open, save) => {
      const { notifications, readAgain } = renderPage();
      const dialog = await open();
      const name = await typeName(dialog);
      inHub = undefined;
      await readAgain();
      await userEvent.click(within(dialog).getByRole("button", { name: save }));
      await waitFor(() =>
        expect(notifications.pushNotification).toHaveBeenCalledWith({
          title: "NotFound",
          variant: "danger",
        })
      );
      expect(name).toBeInTheDocument();
      expect(name).toHaveValue("Typed");

      await userEvent.keyboard("{Escape}");
      expect(
        await screen.findByRole("heading", { name: "Archetype not found" })
      ).toBeInTheDocument();
    }
  );
});
