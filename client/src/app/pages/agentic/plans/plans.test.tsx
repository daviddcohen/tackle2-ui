import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import { Agent, MigrationPlan, ModelProjection } from "@app/agentic";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
  recordProposedRequests,
  stopListReads,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import MigrationPlansPage from "./plans";

// setupTests stubs useLocation; the list's URL state needs the real one.
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const mockGrantedScopes = { all: true, scopes: [] as string[] };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (required: string[]) =>
    mockGrantedScopes.all ||
    required.some((scope) => mockGrantedScopes.scopes.includes(scope)),
}));

const migrator = {
  id: "7",
  name: "Code Migrator",
  model: { id: "1", name: "Claude" },
  skills: [],
} as unknown as Agent;

const claude = {
  id: "1",
  name: "Claude",
  provider: { id: "1", name: "Anthropic" },
  verificationStatus: "verified",
} as ModelProjection;

const quarkus = {
  archetype: { id: 1, name: "Java EE Application" },
  targetProfile: { id: 11, name: "Quarkus 3.x" },
};
const springBoot = {
  archetype: { id: 2, name: "Spring Boot Application" },
  targetProfile: { id: 21, name: "Spring Boot 3" },
};

/** Not run, and no target profile uses it. */
const unused: MigrationPlan = {
  id: "1",
  name: "Java EE to Quarkus",
  description: "",
  stages: [
    {
      id: "s1",
      name: "Migrate",
      agent: { id: "7", name: "Code Migrator" },
      instructions: "",
      requiresApproval: false,
      order: 1,
    },
  ],
  migrationPaths: [],
  runCount: 0,
};

describe("MigrationPlansPage", () => {
  beforeEach(() => {
    mockGrantedScopes.all = true;
    server.use(
      http.get("/hub/archetypes", () =>
        HttpResponse.json([
          { ...quarkus.archetype, profiles: [quarkus.targetProfile] },
        ])
      ),
      http.get("/hub/applications", () => HttpResponse.json([])),
      http.get("/hub/identities", () => HttpResponse.json([]))
    );
  });

  const openList = (...plans: MigrationPlan[]) => {
    stubAgentic(server, {
      plans,
      agents: [migrator],
      models: [claude],
      applicationMigrations: {},
    });
    return renderList();
  };
  let queryClient: QueryClient;
  const renderList = () => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/migration-plans"]}>
          <MigrationPlansPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    return userEvent.setup();
  };

  const row = async (name = unused.name) =>
    (await screen.findByRole("link", { name })).closest("tr") as HTMLElement;
  // Hidden too: an open dialog hides the page from the accessibility tree.
  const kebab = async (name = unused.name) =>
    within(await row(name)).getByRole("button", {
      name: `Actions for ${name}`,
      hidden: true,
    });
  const menuItems = () =>
    screen.getAllByRole("menuitem").map((item) => item.textContent);

  it("lists each plan with the target profiles that use it", async () => {
    openList(
      { ...unused, migrationPaths: [quarkus] },
      {
        ...unused,
        id: "2",
        name: "Two",
        migrationPaths: [quarkus, springBoot],
      },
      { ...unused, id: "3", name: "None" }
    );
    const one = await row();
    expect(
      within(one).getByRole("link", { name: "Java EE to Quarkus" })
    ).toHaveAttribute("href", "/migration-plans/1");
    expect(one).toHaveTextContent("Quarkus 3.x (Java EE Application)");
    expect(
      within(await row("Two")).getByRole("link", { name: "2 target profiles" })
    ).toHaveAttribute("href", "/migration-plans/2?tab=target-profiles");
    expect(await row("None")).toHaveTextContent("Not assigned");
    expect(screen.queryByText("Not ready")).toBeNull();
  });

  it("says Unavailable when the target profiles are unknown", async () => {
    openList({ ...unused, migrationPaths: undefined });
    expect(await row()).toHaveTextContent("Unavailable");
  });

  it("offers to create the first plan", async () => {
    const user = openList();
    await screen.findByText("No migration plans yet");
    const [, create] = screen.getAllByRole("button", {
      name: "Create migration plan",
    });
    await user.click(create);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("says that the list cannot be read, and keeps the rows it read before", async () => {
    const refuse = () =>
      stubAgentic(server, { plans: () => agenticError(403) });
    refuse();
    const user = renderList();
    expect(await screen.findByText("Unable to load data")).toBeInTheDocument();
    stubAgentic(server, { plans: [unused] });
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await row();

    refuse();
    window.dispatchEvent(new Event("focus"));
    const stale = /The information shown could not be refreshed/;
    expect(await screen.findByText(stale)).toBeInTheDocument();
    expect(await row()).toBeInTheDocument();
  });

  it("says why a plan is not ready", async () => {
    stubAgentic(server, {
      plans: [
        unused,
        { ...unused, id: "2", name: "No stages yet", stages: [] },
        {
          ...unused,
          id: "3",
          name: "No model yet",
          stages: [{ ...unused.stages[0], agent: { id: "8", name: "Helper" } }],
        },
      ],
      agents: [migrator, { ...migrator, id: "8", model: { id: "", name: "" } }],
      models: [{ ...claude, verificationStatus: "pending" }],
    });
    const user = renderList();
    for (const [plan, reason] of [
      [unused.name, "A stage uses a model agents cannot use"],
      ["No stages yet", "This plan has no stages"],
      [
        "No model yet",
        "The plan cannot run until there is a model that all its agents can use.",
      ],
    ]) {
      await user.click(
        await within(await row(plan)).findByRole("button", {
          name: "Not ready",
        })
      );
      expect(await screen.findByRole("dialog")).toHaveTextContent(reason);
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });

  it("runs the plan of the row, and not one without stages", async () => {
    const user = openList(unused, {
      ...unused,
      id: "2",
      name: "No stages yet",
      stages: [],
    });
    await user.click(await kebab("No stages yet"));
    const blocked = screen.getByRole("menuitem", {
      name: "Run migration plan",
    });
    expect(blocked).toHaveAttribute("aria-disabled", "true");
    expect(blocked).toHaveAccessibleDescription("No stages");
    await user.keyboard("{Escape}");

    await chooseFromMenu(user, await kebab(), "Run migration plan");
    const dialog = await screen.findByRole("dialog", {
      name: "Run migration plan",
    });
    expect(await within(dialog).findByText(unused.name)).toBeInTheDocument();
  });

  it.each([
    ["see the plans", [], []],
    ["run them", ["agentic.workflowruns:post"], ["Run migration plan"]],
    [
      "change them",
      ["agentic.workflows:put", "agentic.workflows:delete"],
      ["Edit", "Delete"],
    ],
  ])("offers a user who may %s only that", async (_, scopes, actions) => {
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = ["agentic.workflows:get", ...scopes];
    const user = openList(unused);
    await row();
    const canChange = actions.includes("Edit");
    expect(
      screen.queryAllByRole("button", { name: "Create migration plan" })
    ).toHaveLength(canChange ? 1 : 0);
    if (actions.length === 0) {
      expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
      return;
    }
    await user.click(await kebab());
    expect(menuItems()).toEqual(actions);
  });

  it("deletes the plan of the row after a confirm", async () => {
    const user = openList(unused, { ...unused, id: "2", name: "Other plan" });
    const writes = recordAgenticWrites(server, "plans", {
      delete: defaultReply,
    });
    await chooseFromMenu(user, await kebab("Other plan"), "Delete");
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Other plan");
    expect(writes.delete).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(writes.delete).toEqual(["2"]));
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Create migration plan",
          hidden: true,
        })
      ).toHaveFocus()
    );
  });

  it.each<[string, Partial<MigrationPlan>, string]>([
    ["with runs", { runCount: 2 }, "Used by 2 plan runs"],
    [
      "that a target profile uses",
      { migrationPaths: [quarkus] },
      "Used by Quarkus 3.x (Java EE Application)",
    ],
    [
      "whose target profiles are unknown",
      { migrationPaths: undefined },
      "Usage could not be checked. Try again later.",
    ],
  ])("does not delete a plan %s, and says so", async (_, usage, reason) => {
    const user = openList({ ...unused, ...usage });
    await user.click(await kebab());
    const remove = screen.getByRole("menuitem", { name: "Delete" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    expect(remove).toHaveAccessibleDescription(reason);
  });

  it("does not delete a plan whose runs could not be read", async () => {
    const user = openList(unused);
    stubAgentic(server, { planRuns: () => agenticError(403) });
    await user.click(await kebab());
    expect(
      screen.getByRole("menuitem", { name: "Delete" })
    ).toHaveAccessibleDescription(
      "Usage could not be checked. Try again later."
    );
  });

  it("does not change a plan that Konveyor manages", async () => {
    const user = openList({ ...unused, operatorManaged: true });
    await user.click(await kebab());
    for (const name of ["Edit", "Delete"]) {
      expect(screen.getByRole("menuitem", { name })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
    }
  });

  it("opens an edit, returns focus when it closes, and then an empty new plan", async () => {
    const user = openList(unused);
    const name = () => screen.findByRole("textbox", { name: /^Name/ });
    await chooseFromMenu(user, await kebab(), "Edit");
    expect(await name()).toHaveValue(unused.name);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(async () => expect(await kebab()).toHaveFocus());

    await user.click(
      screen.getByRole("button", { name: "Create migration plan" })
    );
    expect(await name()).toHaveValue("");
  });

  const saveFromReview = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Review" }));
    const save = screen.getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };

  it.each(["slow", "failed"] as const)(
    "opens the wizard with the first save while the next read of the list is %s",
    async (how) => {
      const user = openList(unused);
      recordAgenticWrites(server, "plans", { update: defaultReply });
      const openDescription = async () => {
        await chooseFromMenu(user, await kebab(), "Edit");
        return screen.findByRole("textbox", { name: /^Description/ });
      };
      await user.type(await openDescription(), "New description");
      // The wizard's own reads must have their answers before these change.
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      stopListReads(server, "/hub/agentic/workflows", how);
      await saveFromReview(user);
      expect(await openDescription()).toHaveValue("New description");
    }
  );

  it("returns focus to the row's menu after a save that changed the target profiles", async () => {
    const user = openList({ ...unused, migrationPaths: [quarkus] });
    recordAgenticWrites(server, "plans", {
      update: defaultReply,
      unassign: defaultReply,
    });
    await chooseFromMenu(user, await kebab(), "Edit");
    const clear = await screen.findByRole("button", { name: /^Clear/ });
    await waitFor(() => expect(clear).toBeEnabled());
    await user.click(clear);
    await saveFromReview(user);
    await waitFor(async () => expect(await kebab()).toHaveFocus());
    // The next test would record the reads that are still on their way.
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  });

  it("has no target profiles, and asks for none, with every capability off", async () => {
    withoutCapabilities();
    const proposed = recordProposedRequests(server);
    const user = openList({ ...unused, migrationPaths: undefined });
    await user.click(await kebab());
    expect(
      screen.getByRole("menuitem", { name: "Delete" })
    ).not.toHaveAttribute("aria-disabled", "true");
    expect(
      screen.queryByRole("columnheader", { name: "Target profiles" })
    ).toBeNull();
    proposed.stop();
    expect(proposed.sent).toEqual([]);
  });
});
