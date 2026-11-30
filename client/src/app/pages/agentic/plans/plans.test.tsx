import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { rest } from "msw";
import { MemoryRouter } from "react-router-dom";

import { Agent, MigrationPlan, ModelProjection } from "@app/agentic";
import { agenticKeys } from "@app/queries/agentic/keys";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import MigrationPlansPage from "./plans";

// setupTests stubs useLocation; the list's URL state needs the real one.
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

const mockGrantedScopes: { all: boolean; scopes: string[] } = {
  all: true,
  scopes: [],
};
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (required: string[]) =>
    mockGrantedScopes.all ||
    required.some((scope) => mockGrantedScopes.scopes.includes(scope)),
}));

const agent: Agent = {
  id: "7",
  name: "Code Migrator",
  description: "",
  model: { id: "1", name: "Claude" },
  skills: [],
  prompt: "",
  capabilities: [],
  parameters: [],
};

const model = {
  id: "1",
  name: "Claude",
  provider: { id: "1", name: "Anthropic" },
  verificationStatus: "verified",
} as ModelProjection;

const basePlan: MigrationPlan = {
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
  migrationPaths: [
    {
      archetype: { id: 1, name: "Java EE Application" },
      targetProfile: { id: 11, name: "Quarkus 3.x" },
    },
  ],
  applicationImpact: {
    matching: 3,
    applications: [
      { id: 3, name: "Billing" },
      { id: 1, name: "Customer Management" },
      { id: 2, name: "Inventory Service" },
    ],
  },
  runCount: 1,
};

const useEndpoints = ({
  plans = [basePlan],
  models = [model],
  agents = [agent],
}: {
  plans?: MigrationPlan[];
  models?: ModelProjection[];
  agents?: Agent[];
}) => {
  stubAgentic(server, {
    plans,
    agents,
    models,
    applicationMigrations: {},
  });
  server.use(
    rest.get("/hub/archetypes", (_req, res, ctx) => res(ctx.json([])))
  );
};

const renderList = (queryClient?: QueryClient) => {
  const page = (
    <MemoryRouter initialEntries={["/migration-plans"]}>
      <MigrationPlansPage />
    </MemoryRouter>
  );
  return render(
    queryClient != null ? (
      <QueryClientProvider client={queryClient}>{page}</QueryClientProvider>
    ) : (
      page
    )
  );
};

const row = async (name: string) =>
  (await screen.findByRole("link", { name })).closest("tr") as HTMLElement;

describe("MigrationPlansPage", () => {
  afterEach(() => {
    mockGrantedScopes.all = true;
    mockGrantedScopes.scopes = [];
  });

  it("lists each plan's name and target profiles, and nothing else", async () => {
    useEndpoints({});
    renderList();
    const plan = await row("Java EE to Quarkus");
    expect(
      screen
        .getAllByRole("columnheader")
        // The table controls add an unnamed column after the data.
        .filter((header) => header.textContent !== "")
        .map((header) => header.textContent)
    ).toEqual(["terms.name", "terms.targetProfiles", "actions.rowActions"]);
    // One target profile is shown inline (its copy and link are covered by
    // the cell's own tests, which render English).
    expect(
      within(plan).getByText("agentic.plan.targetProfilePath")
    ).toBeInTheDocument();
    expect(within(plan).queryByLabelText(/configurationCheck/)).toBeNull();
  });

  it("explains the Target profiles column in a help popover", async () => {
    const user = userEvent.setup();
    useEndpoints({});
    renderList();
    await row("Java EE to Quarkus");
    await user.click(
      screen.getByRole("button", {
        name: "agentic.plan.targetProfilesHelpLabel",
      })
    );
    expect(
      await screen.findByText("agentic.plan.targetProfilesHelp")
    ).toBeInTheDocument();
    // Translated close button and a named dialog, not PF's English defaults.
    expect(
      screen.getByRole("dialog", {
        name: "agentic.plan.targetProfilesHelpLabel",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "actions.close" })
    ).toBeInTheDocument();
  });

  it("says Not assigned when no target profile uses the plan, Unavailable when unknown", async () => {
    useEndpoints({
      plans: [
        { ...basePlan, id: "3", name: "No profiles", migrationPaths: [] },
      ],
    });
    const { unmount } = renderList();
    const none = await row("No profiles");
    expect(
      within(none).getByText("agentic.execution.notAssigned")
    ).toBeInTheDocument();
    expect(within(none).getAllByRole("link")).toHaveLength(1);
    unmount();

    // Not reported (the real backend): unknown, never "Not assigned". The
    // Hub reports the target profiles of every plan or of none.
    useEndpoints({ plans: [{ ...basePlan, migrationPaths: undefined }] });
    renderList();
    const unknown = await row("Java EE to Quarkus");
    expect(
      within(unknown).getByText("agentic.common.unavailable")
    ).toBeInTheDocument();
    expect(
      within(unknown).queryByText("agentic.execution.notAssigned")
    ).toBeNull();
  });

  it("counts several target profiles and lists them in a popover", async () => {
    const user = userEvent.setup();
    useEndpoints({
      plans: [
        {
          ...basePlan,
          migrationPaths: [
            ...basePlan.migrationPaths!,
            {
              archetype: { id: 2, name: "Spring Boot Application" },
              targetProfile: { id: 21, name: "Spring Boot 3" },
            },
          ],
        },
      ],
    });
    renderList();
    const plan = await row("Java EE to Quarkus");
    await user.click(
      within(plan).getByRole("button", {
        name: "agentic.plan.targetProfileCount",
      })
    );
    const popover = await screen.findByRole("dialog", {
      name: "agentic.plan.targetProfilesOfPlan",
    });
    expect(within(popover).getAllByRole("listitem")).toHaveLength(2);
    expect(
      within(popover).getByRole("button", { name: "actions.close" })
    ).toBeInTheDocument();
  });

  it("marks a plan whose stages use a model that is not verified", async () => {
    useEndpoints({ models: [{ ...model, verificationStatus: "pending" }] });
    renderList();
    const plan = await row("Java EE to Quarkus");
    expect(
      await within(plan).findByLabelText(
        "agentic.plan.configurationCheck.models.unavailable"
      )
    ).toBeInTheDocument();
  });

  it("marks a plan whose stage agent has no model as such, not as an unverified model", async () => {
    useEndpoints({ agents: [{ ...agent, model: { id: "", name: "" } }] });
    renderList();
    const plan = await row("Java EE to Quarkus");
    expect(
      await within(plan).findByLabelText(
        "agentic.plan.configurationCheck.agentModels.missing"
      )
    ).toBeInTheDocument();
    expect(
      within(plan).queryByLabelText(
        /agentic\.plan\.configurationCheck\.models\.unavailable/
      )
    ).toBeNull();
  });

  it("marks no plan for having no target profile", async () => {
    // Plans no target profile uses run when someone picks them: not an issue.
    useEndpoints({
      plans: [
        { ...basePlan, migrationPaths: [] },
        { ...basePlan, id: "9", name: "No stages yet", stages: [] },
      ],
    });
    renderList();
    const plan = await row("Java EE to Quarkus");
    // The checks have run once the plan without stages shows its marker.
    expect(
      await within(await row("No stages yet")).findByLabelText(
        "agentic.plan.configurationCheck.stages.empty"
      )
    ).toBeInTheDocument();
    expect(within(plan).queryByLabelText(/configurationCheck/)).toBeNull();
  });

  it("shows no marker until agents and models load, and none if they fail", async () => {
    let releaseModels = () => {};
    const modelsReleased = new Promise<void>((resolve) => {
      releaseModels = resolve;
    });
    const unverified = { ...model, verificationStatus: "pending" as const };
    useEndpoints({});
    stubAgentic(server, {
      models: async () => {
        await modelsReleased;
        return [unverified];
      },
    });
    const marker = "agentic.plan.configurationCheck.models.unavailable";
    const { unmount } = renderList();
    const plan = await row("Java EE to Quarkus");
    expect(within(plan).queryByLabelText(marker)).toBeNull();
    releaseModels();
    expect(await within(plan).findByLabelText(marker)).toBeInTheDocument();
    unmount();

    // A plan without stages has an issue whatever agents say, but no marker
    // is shown while the agents query has failed.
    let agentRequests = 0;
    useEndpoints({ plans: [{ ...basePlan, stages: [] }] });
    stubAgentic(server, {
      agents: () => {
        agentRequests += 1;
        return agenticError(500);
      },
    });
    const queryClient = new QueryClient();
    renderList(queryClient);
    const failed = await row("Java EE to Quarkus");
    // The request and its one retry have both failed, and every query has
    // settled.
    await waitFor(
      () => {
        expect(agentRequests).toBe(2);
        expect(queryClient.isFetching()).toBe(0);
      },
      { timeout: 5000 }
    );
    expect(within(failed).queryByLabelText(/configurationCheck/)).toBeNull();
  });

  it("offers Edit, Run migration plan, a separator and Delete", async () => {
    const user = userEvent.setup();
    useEndpoints({});
    renderList();
    const plan = await row("Java EE to Quarkus");
    await user.click(
      within(plan).getByRole("button", { name: /Kebab toggle/ })
    );
    const menu = screen.getByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent)
    ).toEqual([
      "actions.edit",
      "agentic.execution.startMigration",
      "actions.delete",
    ]);
    expect(within(menu).getByRole("separator")).toBeInTheDocument();
    const runItem = screen.getByRole("menuitem", {
      name: "agentic.execution.startMigration",
    });
    expect(runItem).not.toHaveAttribute("aria-disabled", "true");

    // It opens the dialog on this plan's applications, with the plan fixed.
    await user.click(runItem);
    const dialog = await screen.findByRole("dialog", {
      name: "agentic.execution.startMigration",
    });
    expect(
      within(dialog).getByText(
        "agentic.execution.preflightDescriptionPlanProfile"
      )
    ).toBeInTheDocument();
    expect(
      await within(dialog).findByText("Inventory Service")
    ).toBeInTheDocument();
  });

  describe("modals opened from the row kebab", () => {
    /** Not run and not used by a target profile, so Delete is enabled. */
    const unusedPlan: MigrationPlan = {
      ...basePlan,
      id: "2",
      name: "Unused plan",
      migrationPaths: [],
      applicationImpact: { matching: 0, applications: [] },
      runCount: 0,
    };
    // Hidden too: an open modal hides the page from the accessibility tree.
    const kebabIn = (plan: HTMLElement) =>
      within(plan).getByRole("button", { name: /Kebab toggle/, hidden: true });

    it("returns focus to the row kebab when Edit or Run migration plan closes", async () => {
      const user = userEvent.setup();
      useEndpoints({});
      renderList();
      // Found again on each pass, in case a refetch rendered a new kebab.
      const toggle = async () => kebabIn(await row("Java EE to Quarkus"));
      for (const item of ["actions.edit", "agentic.execution.startMigration"]) {
        await chooseFromMenu(user, await toggle(), item);
        await screen.findByRole("dialog");
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await waitFor(async () => expect(await toggle()).toHaveFocus());
      }
    });

    it("returns focus to the row kebab after an edit is saved", async () => {
      const user = userEvent.setup();
      useEndpoints({});
      const writes = recordAgenticWrites(server, "plans", {
        update: defaultReply,
      });
      renderList();
      const toggle = async () => kebabIn(await row("Java EE to Quarkus"));
      await chooseFromMenu(user, await toggle(), "actions.edit");
      const wizard = await screen.findByRole("dialog");
      const next = () => within(wizard).getByRole("button", { name: "Next" });
      for (let step = 0; step < 3; step++) {
        await waitFor(() => expect(next()).toBeEnabled());
        await user.click(next());
      }
      await user.click(
        await within(wizard).findByRole("button", { name: "actions.save" })
      );
      await waitFor(() => expect(writes.update).toHaveLength(1));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(async () => expect(await toggle()).toHaveFocus());
    });

    it("returns focus to the row kebab when Delete is cancelled", async () => {
      const user = userEvent.setup();
      useEndpoints({ plans: [unusedPlan] });
      renderList();
      const toggle = kebabIn(await row("Unused plan"));
      await chooseFromMenu(user, toggle, "actions.delete");
      const dialog = await screen.findByRole("dialog");
      await user.click(
        within(dialog).getByRole("button", { name: "actions.cancel" })
      );
      expect(toggle).toHaveFocus();
    });

    it("moves focus to Create migration plan once a delete is confirmed", async () => {
      const user = userEvent.setup();
      useEndpoints({ plans: [basePlan, unusedPlan] });
      const writes = recordAgenticWrites(server, "plans", {
        delete: defaultReply,
      });
      renderList();
      const toggle = kebabIn(await row("Unused plan"));
      await chooseFromMenu(user, toggle, "actions.delete");
      const dialog = await screen.findByRole("dialog");
      within(dialog).getByRole("button", { name: "actions.delete" }).focus();
      await user.keyboard("{Enter}");
      await waitFor(() => expect(writes.delete).toEqual(["2"]));
      expect(
        screen.getByRole("button", {
          name: "agentic.plan.createTitle",
          hidden: true,
        })
      ).toHaveFocus();
    });
  });

  it("disables Run migration plan with the reason", async () => {
    const user = userEvent.setup();
    useEndpoints({
      plans: [
        { ...basePlan, applicationImpact: { matching: 0, applications: [] } },
      ],
    });
    renderList();
    const plan = await row("Java EE to Quarkus");
    await user.click(
      within(plan).getByRole("button", { name: /Kebab toggle/ })
    );
    const runItem = screen.getByRole("menuitem", {
      name: "agentic.execution.startMigration",
    });
    expect(runItem).toHaveAttribute("aria-disabled", "true");
    // The reason is the item's description and its tooltip on hover.
    expect(runItem).toHaveAccessibleDescription(
      "agentic.plan.runBlocked.noApplications"
    );
    await user.hover(runItem);
    expect(
      await screen.findByText("agentic.plan.runBlocked.noApplications", {
        selector: '[role="tooltip"] *',
      })
    ).toBeInTheDocument();
  });

  it("shows the Run reason when the disabled item gets keyboard focus", async () => {
    const user = userEvent.setup();
    useEndpoints({
      plans: [
        { ...basePlan, applicationImpact: { matching: 0, applications: [] } },
      ],
    });
    renderList();
    const plan = await row("Java EE to Quarkus");
    await user.click(
      within(plan).getByRole("button", { name: /Kebab toggle/ })
    );
    const runItem = screen.getByRole("menuitem", {
      name: "agentic.execution.startMigration",
    });
    expect(runItem).toHaveAttribute("id", "migration-plans-table-row-1-run");
    // Arrow keys move through the items until Run has focus.
    for (let step = 0; step < 4 && document.activeElement !== runItem; step++)
      await user.keyboard("{ArrowDown}");
    expect(runItem).toHaveFocus();
    expect(runItem).toHaveAccessibleDescription(
      "agentic.plan.runBlocked.noApplications"
    );
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "agentic.plan.runBlocked.noApplications"
    );
  });

  it("offers Edit and Delete but no Run with the plan scope alone", async () => {
    const user = userEvent.setup();
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = [
      "agentic.workflows:get",
      "agentic.workflows:post",
      "agentic.workflows:put",
      "agentic.workflows:delete",
    ];
    useEndpoints({});
    renderList();
    const plan = await row("Java EE to Quarkus");
    await user.click(
      within(plan).getByRole("button", { name: /Kebab toggle/ })
    );
    const menu = screen.getByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent)
    ).toEqual(["actions.edit", "actions.delete"]);
    expect(within(menu).getByRole("separator")).toBeInTheDocument();
  });

  it("does not block running on a model that is not verified", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: [{ ...model, verificationStatus: "pending" }] });
    renderList();
    const plan = await row("Java EE to Quarkus");
    // The marker still warns.
    await within(plan).findByLabelText(
      "agentic.plan.configurationCheck.models.unavailable"
    );
    await user.click(
      within(plan).getByRole("button", { name: /Kebab toggle/ })
    );
    expect(
      screen.getByRole("menuitem", { name: "agentic.execution.startMigration" })
    ).not.toHaveAttribute("aria-disabled", "true");
  });

  it("offers only Run migration plan with the run scope alone", async () => {
    const user = userEvent.setup();
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = [
      "agentic.workflows:get",
      "agentic.workflowruns:post",
    ];
    useEndpoints({
      plans: [{ ...basePlan, stages: [] }],
    });
    renderList();
    const plan = await row("Java EE to Quarkus");
    expect(
      screen.queryByRole("button", { name: "agentic.plan.createTitle" })
    ).toBeNull();
    await user.click(
      within(plan).getByRole("button", { name: /Kebab toggle/ })
    );
    const menu = screen.getByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent)
    ).toEqual(["agentic.execution.startMigration"]);
    expect(within(menu).queryByRole("separator")).toBeNull();
    // No edit fix for a user who cannot edit.
    await user.hover(within(menu).getByRole("menuitem"));
    expect(
      await screen.findByText("agentic.plan.runBlocked.noStages", {
        selector: '[role="tooltip"] *',
      })
    ).toBeInTheDocument();
  });

  it("filters by the archetypes of the target profiles, with Not assigned", async () => {
    const user = userEvent.setup();
    useEndpoints({
      plans: [
        basePlan,
        {
          ...basePlan,
          id: "2",
          name: "Spring Boot upgrade",
          migrationPaths: [
            {
              archetype: { id: 2, name: "Spring Boot Application" },
              targetProfile: { id: 21, name: "Spring Boot 3" },
            },
          ],
        },
        { ...basePlan, id: "3", name: "Draft plan", migrationPaths: [] },
        {
          ...basePlan,
          id: "4",
          name: "Java lift and shift",
          // Shared by target profiles of two archetypes.
          migrationPaths: [
            {
              archetype: { id: 1, name: "Java EE Application" },
              targetProfile: { id: 12, name: "OpenJDK 21 on OpenShift" },
            },
            {
              archetype: { id: 2, name: "Spring Boot Application" },
              targetProfile: { id: 22, name: "Spring Boot on OpenShift" },
            },
          ],
        },
      ],
    });
    const { unmount } = renderList();
    await row("Java EE to Quarkus");
    // The category toggle, not the Name column's sort button.
    const filterByArchetype = async () => {
      const categories = screen
        .getAllByRole("button", { name: "terms.name" })
        .find((button) => button.getAttribute("aria-haspopup") === "menu");
      await user.click(categories as HTMLElement);
      await user.click(
        await screen.findByRole("menuitem", { name: "terms.archetype" })
      );
      await user.click(screen.getByRole("combobox"));
      return screen.getAllByRole("menuitem");
    };
    // Only archetypes whose target profiles use a listed plan.
    const options = await filterByArchetype();
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      "Java EE Application",
      "Spring Boot Application",
      "agentic.execution.notAssigned",
    ]);
    await user.click(within(options[2]).getByRole("checkbox"));
    await waitFor(() =>
      expect(
        screen.queryByRole("link", { name: "Java EE to Quarkus" })
      ).toBeNull()
    );
    expect(
      screen.queryByRole("link", { name: "Spring Boot upgrade" })
    ).toBeNull();
    // The rows the column says Not assigned for.
    expect(
      within(await row("Draft plan")).getByText("agentic.execution.notAssigned")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Java lift and shift" })
    ).toBeNull();
    await user.click(within(options[2]).getByRole("checkbox"));
    await user.click(within(options[1]).getByRole("checkbox"));
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Draft plan" })).toBeNull()
    );
    // A plan matches every archetype one of its target profiles belongs to.
    for (const name of ["Spring Boot upgrade", "Java lift and shift"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(
      screen.queryByRole("link", { name: "Java EE to Quarkus" })
    ).toBeNull();
    unmount();

    // Target profiles not reported (the Hub reports every plan's or none):
    // unknown, in no option.
    useEndpoints({
      plans: [
        { ...basePlan, id: "5", name: "Unreported", migrationPaths: undefined },
      ],
    });
    renderList();
    await row("Unreported");
    const unknownOptions = await filterByArchetype();
    expect(unknownOptions.map((option) => option.textContent?.trim())).toEqual([
      "agentic.execution.notAssigned",
    ]);
    await user.click(within(unknownOptions[0]).getByRole("checkbox"));
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Unreported" })).toBeNull()
    );
  });

  it("disables Edit and Delete of a plan managed by Konveyor", async () => {
    const user = userEvent.setup();
    useEndpoints({
      plans: [
        {
          ...basePlan,
          operatorManaged: true,
          applicationImpact: { matching: 0 },
          runCount: 0,
        },
      ],
    });
    renderList();
    const plan = await row("Java EE to Quarkus");
    await user.click(
      within(plan).getByRole("button", { name: /Kebab toggle/ })
    );
    for (const name of ["actions.edit", "actions.delete"]) {
      expect(screen.getByRole("menuitem", { name })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
    }
  });

  it("offers a create action in the empty state", async () => {
    useEndpoints({ plans: [] });
    renderList();
    expect(
      await screen.findByText("agentic.plan.emptyDescription")
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "agentic.plan.createTitle" })
    ).toHaveLength(2);
  });

  it("is read-only without the plan write scope", async () => {
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = ["agentic.workflows:get"];
    useEndpoints({});
    renderList();
    await row("Java EE to Quarkus");
    expect(
      screen.queryByRole("button", { name: "agentic.plan.createTitle" })
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /Kebab toggle/ })).toBeNull();
    expect(
      screen.queryByRole("columnheader", { name: "actions.rowActions" })
    ).toBeNull();
  });

  it("explains where plans come from when the list is empty and read-only", async () => {
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = ["agentic.workflows:get"];
    useEndpoints({ plans: [] });
    renderList();
    expect(
      await screen.findByText("agentic.plan.emptyDescriptionReadOnly")
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /createTitle/ })).toBeNull()
    );
  });

  it("opens the warning marker's tooltip from the keyboard", async () => {
    const user = userEvent.setup();
    useEndpoints({ models: [{ ...model, verificationStatus: "pending" }] });
    renderList();
    const marker = await within(await row("Java EE to Quarkus")).findByRole(
      "img",
      { name: "agentic.plan.configurationCheck.models.unavailable" }
    );
    // Tab from the start of the page until the marker, or past every stop.
    for (let i = 0; i < 20 && document.activeElement !== marker; i++) {
      await user.tab();
    }
    expect(marker).toHaveFocus();
    expect(
      await screen.findByText(
        "agentic.plan.configurationCheck.models.unavailable",
        { selector: '[role="tooltip"] *' }
      )
    ).toBeInTheDocument();
  });

  it("refetches nothing when the wizard closes without saving", async () => {
    const plansKey = agenticKeys.list("plans");
    const user = userEvent.setup();
    let listRequests = 0;
    useEndpoints({});
    stubAgentic(server, {
      plans: ({ id }) => {
        if (id == null) listRequests += 1;
        return [basePlan];
      },
    });
    const queryClient = new QueryClient();
    renderList(queryClient);
    await row("Java EE to Quarkus");
    await user.click(
      screen.getByRole("button", { name: "agentic.plan.createTitle" })
    );
    const wizard = await screen.findByRole("dialog");
    // The wizard reads the plans too (the name check): count from here.
    await waitFor(() =>
      expect(queryClient.isFetching({ queryKey: plansKey })).toBe(0)
    );
    const before = listRequests;
    await user.click(
      within(wizard).getByRole("button", { name: "agentic.plan.closeWizard" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(queryClient.isFetching({ queryKey: plansKey })).toBe(0);
    expect(listRequests).toBe(before);
    expect(
      screen.getByRole("link", { name: "Java EE to Quarkus" })
    ).toBeVisible();
  });

  describe("without target profile plans on the server", () => {
    beforeEach(() => withCapabilities({ targetProfilePlans: false }));

    // The Hub reports neither target profiles nor applications.
    const hubPlan: MigrationPlan = {
      ...basePlan,
      migrationPaths: undefined,
      applicationImpact: undefined,
      runCount: 0,
    };

    it("describes plans without target profiles", async () => {
      useEndpoints({ plans: [hubPlan] });
      renderList();
      await row("Java EE to Quarkus");
      expect(
        screen.getByText("agentic.plan.plansDescriptionNoProfiles")
      ).toBeInTheDocument();
      expect(screen.queryByText("agentic.plan.plansDescription")).toBeNull();
    });

    it("has no Target profiles column and offers no archetype filter", async () => {
      const user = userEvent.setup();
      useEndpoints({ plans: [{ ...hubPlan, migrationPaths: [] }] });
      renderList();
      const plan = await row("Java EE to Quarkus");
      // A column that would read Unavailable in every row is left out.
      expect(
        screen.queryByRole("columnheader", { name: /terms\.targetProfiles/ })
      ).toBeNull();
      expect(within(plan).getAllByRole("cell")).toHaveLength(2);
      expect(within(plan).queryByText("agentic.common.unavailable")).toBeNull();
      expect(
        within(plan).queryByText("agentic.execution.notAssigned")
      ).toBeNull();
      // The category menu offers the name filter alone.
      const categories = screen
        .getAllByRole("button", { name: "terms.name" })
        .find((button) => button.getAttribute("aria-haspopup") === "menu");
      await user.click(categories as HTMLElement);
      expect(
        (await screen.findAllByRole("menuitem")).map((item) => item.textContent)
      ).toEqual(["terms.name"]);
    });

    it("offers Delete for a plan without runs, and Run only from the Application inventory", async () => {
      const user = userEvent.setup();
      useEndpoints({ plans: [hubPlan] });
      renderList();
      const plan = await row("Java EE to Quarkus");
      await user.click(
        within(plan).getByRole("button", { name: /Kebab toggle/ })
      );
      expect(
        screen.getByRole("menuitem", { name: "actions.delete" })
      ).not.toHaveAttribute("aria-disabled", "true");
      // The plan has no applications of its own to run.
      const runItem = screen.getByRole("menuitem", {
        name: "agentic.execution.startMigration",
      });
      expect(runItem).toHaveAttribute("aria-disabled", "true");
      expect(runItem).toHaveAccessibleDescription(
        "agentic.plan.runBlocked.fromApplications"
      );
      await user.click(runItem);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("blocks the delete of a plan with runs", async () => {
      const user = userEvent.setup();
      useEndpoints({ plans: [{ ...hubPlan, runCount: 2 }] });
      renderList();
      const plan = await row("Java EE to Quarkus");
      await user.click(
        within(plan).getByRole("button", { name: /Kebab toggle/ })
      );
      const deleteItem = screen.getByRole("menuitem", {
        name: "actions.delete",
      });
      expect(deleteItem).toHaveAttribute("aria-disabled", "true");
      expect(deleteItem).toHaveAccessibleDescription(
        "agentic.plan.deleteUsedByRuns"
      );
    });
  });
});
