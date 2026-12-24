import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { BrowserRouter, Route, Routes } from "react-router";

import { DevPaths } from "@app/Paths";
import {
  Agent,
  MigrationPlan,
  ModelProjection,
  PlanRun,
  SkillsByStage,
  StageSkill,
} from "@app/agentic";
import { adminScopes, architectScopes } from "@app/auth/roles-to-scopes";
import {
  agenticError,
  defaultReply,
  recordAgenticWrites,
  recordProposedRequests,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import {
  planRunLinkName,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import PlanDetailsPage from "./plan-details";

// setupTests stubs useLocation; the URL tabs and the delete redirect need the real one.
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
const openJdk = {
  archetype: { id: 3, name: "Legacy Java" },
  targetProfile: { id: 32, name: "OpenJDK 21" },
};

const plan: MigrationPlan = {
  id: "1",
  name: "Java EE to Quarkus",
  description: "Moves Java EE applications.",
  stages: [
    {
      id: "s1",
      name: "Migrate",
      agent: { id: "7", name: "Code Migrator" },
      instructions: "1. Read the pom\n2. Update it",
      requiresApproval: true,
      order: 1,
    },
  ],
  migrationPaths: [],
  runCount: 0,
};

const run = {
  name: "java-ee-to-quarkus-x7k2p",
  plan: { id: plan.id, name: plan.name },
  application: { id: 1, name: "Billing" },
  status: "Succeeded",
  targetBranch: "konveyor/migration",
  createdAt: "2026-11-10T10:05:00Z",
  stageRuns: [],
} satisfies PlanRun;

const skill = (
  id: string,
  name: string,
  from: StageSkill["from"][0],
  excluded = false
): StageSkill => ({
  skill: { id, name },
  loadPolicy: "skill",
  from: [from],
  excluded,
});

const skillsByStage: SkillsByStage = {
  stages: [
    {
      order: 1,
      name: "Migrate",
      agent: { id: "7", name: "Code Migrator" },
      skills: [
        skill("3", "Quarkus best practices", {
          kind: "agent",
          agent: { id: "7", name: "Code Migrator" },
        }),
        skill(
          "4",
          "Jakarta namespaces",
          { kind: "agent", agent: { id: "7", name: "Code Migrator" } },
          true
        ),
      ],
    },
  ],
  everyStage: [
    {
      skills: [
        skill("9", "Quarkus extensions", { kind: "targetProfile", ...quarkus }),
      ],
    },
  ],
};

describe("PlanDetailsPage", () => {
  beforeEach(() => {
    mockGrantedScopes.all = true;
    stubAgentic(server, {
      plans: [plan],
      agents: [migrator],
      models: [claude],
      planRuns: [],
      planSkillsResolve: skillsByStage,
      applicationMigrations: {},
    });
    server.use(
      http.get("/hub/archetypes", () => HttpResponse.json([])),
      http.get("/hub/applications", () => HttpResponse.json([])),
      http.get("/hub/identities", () => HttpResponse.json([]))
    );
  });
  afterEach(() => window.history.replaceState(null, "", "/"));

  let queryClient: QueryClient;
  const openPage = async (tab?: string) => {
    const url = `/migration-plans/1${tab == null ? "" : `?tab=${tab}`}`;
    window.history.replaceState(null, "", url);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Routes>
            <Route
              path={DevPaths.migrationPlanDetails}
              element={<PlanDetailsPage />}
            />
            <Route path={DevPaths.migrationPlans} element="The plans list" />
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    );
    await screen.findByRole("heading", { level: 1, name: plan.name });
    return userEvent.setup();
  };

  const actions = () => screen.getByRole("button", { name: "Actions" });
  const panel = () => within(screen.getByRole("tabpanel"));
  const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent);
  const readAgain = () => window.dispatchEvent(new Event("focus"));
  const stale = /The information shown could not be refreshed/;

  it("shows the plan's stages, each with its agent, model and instructions", async () => {
    stubAgentic(server, {
      plans: [
        {
          ...plan,
          stages: [
            ...plan.stages,
            {
              ...plan.stages[0],
              id: "s2",
              name: "Validate",
              agent: { id: "deleted-agent", name: "" },
              instructions: "",
              order: 2,
            },
          ],
        },
      ],
    });
    const user = await openPage();
    expect(screen.getByText("Moves Java EE applications.")).toBeInTheDocument();
    const stages = within(screen.getByRole("grid", { name: "Stages" }));
    const migrate = await stages.findByRole("row", { name: /Migrate.*Claude/ });
    expect(migrate).toHaveTextContent("Anthropic");
    expect(migrate).toHaveTextContent("Requires approval");
    expect(
      within(migrate).getByRole("link", { name: "Code Migrator" })
    ).toHaveAttribute("href", "/agents/7");
    expect(
      stages.getByRole("row", { name: /Validate.*deleted-agent/ })
    ).toHaveTextContent("Unavailable");

    await user.click(stages.getByRole("button", { name: "Migrate Details" }));
    const instructions = screen.getByText(/Read the pom/);
    expect(instructions.textContent).toBe("1. Read the pom\n2. Update it");
    expect(instructions).toHaveStyle({ whiteSpace: "pre-wrap" });
  });

  it.each<[string, Partial<MigrationPlan>, string[]]>([
    [
      "that Konveyor says is not ready",
      { readiness: { ready: false, message: 'Agent "x" not found' } },
      ["This plan is not ready", 'Agent "x" not found'],
    ],
    ["without stages", { stages: [] }, ["Edit migration plan"]],
  ])("warns about a plan %s", async (_, changes, texts) => {
    stubAgentic(server, { plans: [{ ...plan, ...changes }] });
    await openPage();
    for (const text of texts) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
  });

  it("warns about a plan whose agent needs a parameter", async () => {
    stubAgentic(server, {
      agents: [
        {
          ...migrator,
          parameters: [
            { name: "target", description: "", type: "string", required: true },
          ],
        },
      ],
    });
    await openPage();
    expect(
      await screen.findByText(
        "Agent Code Migrator requires the parameter target"
      )
    ).toBeInTheDocument();
  });

  it.each([
    ["an architect", architectScopes, 0],
    ["an administrator", adminScopes, 1],
  ])(
    "warns %s about a model agents cannot use, with a link only to who can open Models",
    async (_, scopes, links) => {
      mockGrantedScopes.all = false;
      mockGrantedScopes.scopes = scopes;
      stubAgentic(server, {
        models: [{ ...claude, verificationStatus: "pending" }],
      });
      await openPage();
      expect(
        await screen.findByText("A stage uses a model agents cannot use")
      ).toBeInTheDocument();
      expect(
        screen.getByRole("img", { name: /^Agents cannot use Claude/ })
      ).toBeInTheDocument();
      expect(
        screen.queryAllByRole("link", { name: "View models" })
      ).toHaveLength(links);
    }
  );

  it("warns about an agent with no model only when no model can be used", async () => {
    stubAgentic(server, {
      agents: [{ ...migrator, model: { id: "", name: "" } }],
    });
    await openPage();
    await screen.findByRole("row", { name: /Migrate.*Code Migrator.*None$/ });
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("link", { name: "View models" })).toBeNull();

    stubAgentic(server, {
      models: [{ ...claude, verificationStatus: "pending" }],
    });
    readAgain();
    expect(
      await screen.findByText("No usable model for the stage agents")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View models" })
    ).toBeInTheDocument();
  });

  it("does not warn about models that could not be read", async () => {
    stubAgentic(server, { models: () => agenticError(403) });
    await openPage();
    await screen.findByRole("row", { name: /Migrate.*Code Migrator 1$/ });
    expect(screen.queryByText(/cannot use/)).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("opens the target profiles that use the plan from their count", async () => {
    stubAgentic(server, {
      plans: [{ ...plan, migrationPaths: [quarkus, openJdk] }],
    });
    const user = await openPage();
    await user.click(screen.getByRole("link", { name: "2 target profiles" }));
    const tab = screen.getByRole("tab", { name: "Target profiles" });
    await waitFor(() => expect(tab).toHaveFocus());
    expect(
      panel()
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"))
    ).toEqual([
      "/archetypes/1/target-profiles#target-profile-11",
      "/archetypes/3/target-profiles#target-profile-32",
    ]);
  });

  it("offers Edit where no target profile uses the plan", async () => {
    const user = await openPage("target-profiles");
    expect(panel().getByText("Not assigned")).toBeInTheDocument();
    await user.click(panel().getByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("says Unavailable for target profiles that could not be read", async () => {
    stubAgentic(server, { plans: [{ ...plan, migrationPaths: undefined }] });
    await openPage("target-profiles");
    expect(panel().getByText("Unavailable")).toBeInTheDocument();
  });

  it("shows the skills of each stage, where they come from and which are excluded", async () => {
    await openPage("skills");
    const table = within(
      await screen.findByRole("grid", { name: "Skills by stage" })
    );
    const skillRow = (name: RegExp) => table.getByRole("row", { name });
    await table.findByText("Stage 1: Migrate");
    expect(skillRow(/Quarkus best practices/)).toHaveTextContent(
      "Agent: Code Migrator"
    );
    expect(skillRow(/Quarkus best practices/)).not.toHaveTextContent(
      "Excluded"
    );
    expect(skillRow(/Jakarta namespaces/)).toHaveTextContent("Excluded");
    expect(table.getByText("Every stage")).toBeInTheDocument();
    expect(skillRow(/Quarkus extensions/)).toHaveTextContent(
      "Target profile: Quarkus 3.x (Java EE Application)"
    );
    expect(
      table.getByRole("link", { name: "Quarkus best practices" })
    ).toHaveAttribute("href", "/skills/3");
  });

  it("says that the skills could not be loaded, and reads them again", async () => {
    stubAgentic(server, { planSkillsResolve: agenticError(400) });
    const user = await openPage("skills");
    expect(
      await screen.findByText("Skills could not be loaded")
    ).toBeInTheDocument();
    stubAgentic(server, { planSkillsResolve: skillsByStage });
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("Quarkus best practices")
    ).toBeInTheDocument();
  });

  it("offers the first run, then lists the runs, and a plan with runs cannot be deleted", async () => {
    const user = await openPage("runs");
    expect(await screen.findByText("No plan runs yet")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Run migration plan" })
    );
    await screen.findByRole("dialog", { name: "Run migration plan" });
    await user.keyboard("{Escape}");

    // While the dialog's reads are on their way, the page shares their answer.
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    stubAgentic(server, { planRuns: [run] });
    readAgain();
    expect(
      await screen.findByRole("link", { name: planRunLinkName(run.name) })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("columnheader", { name: "Migration plan" })
    ).toBeNull();
    await user.click(actions());
    await user.hover(screen.getByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText("Used by 1 plan run")).toBeInTheDocument();
  });

  it("does not say that there are no runs when they could not be read", async () => {
    stubAgentic(server, { planRuns: () => agenticError(403) });
    await openPage("runs");
    expect(await screen.findByText("Unable to load data")).toBeInTheDocument();
    expect(screen.queryByText("No plan runs yet")).toBeNull();
  });

  it.each([
    ["see the plan", [], []],
    ["run it", ["agentic.workflowruns:post"], ["Run migration plan"]],
    [
      "change it",
      ["agentic.workflows:put", "agentic.workflows:delete"],
      ["Edit", "Delete"],
    ],
  ])("offers a user who may %s only that", async (_, scopes, items) => {
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = ["agentic.workflows:get", ...scopes];
    const user = await openPage();
    if (items.length === 0) {
      expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
      return;
    }
    await user.click(actions());
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(items);
  });

  it("runs this plan from Actions, and returns focus there", async () => {
    const user = await openPage();
    await chooseFromMenu(user, actions(), "Run migration plan");
    const dialog = await screen.findByRole("dialog", {
      name: "Run migration plan",
    });
    expect(await within(dialog).findByText(plan.name)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(actions()).toHaveFocus());
  });

  it("does not run a plan without stages, or delete one that is used", async () => {
    stubAgentic(server, {
      plans: [{ ...plan, stages: [], migrationPaths: [quarkus] }],
    });
    const user = await openPage();
    await user.click(actions());
    for (const [name, reason] of [
      ["Run migration plan", "No stages"],
      ["Delete", "Used by Quarkus 3.x (Java EE Application)"],
    ]) {
      const item = screen.getByRole("menuitem", { name });
      expect(item).toHaveAttribute("aria-disabled", "true");
      await user.hover(item);
      expect(await screen.findByText(reason)).toBeInTheDocument();
    }
  });

  it("does not change a plan that Konveyor manages", async () => {
    stubAgentic(server, { plans: [{ ...plan, operatorManaged: true }] });
    const user = await openPage();
    await user.click(actions());
    for (const name of ["Edit", "Delete"]) {
      expect(screen.getByRole("menuitem", { name })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
    }
  });

  it("deletes the plan after a confirm, and returns to the list", async () => {
    const writes = recordAgenticWrites(server, "plans", {
      delete: defaultReply,
    });
    const user = await openPage();
    await chooseFromMenu(user, actions(), "Delete");
    expect(writes.delete).toEqual([]);
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete",
      })
    );
    expect(await screen.findByText("The plans list")).toBeInTheDocument();
    expect(writes.delete).toEqual(["1"]);
  });

  it("keeps the page through a failed refresh, and says so", async () => {
    const user = await openPage();
    stubAgentic(server, { plans: () => agenticError(403) });
    readAgain();
    expect(await screen.findByText(stale)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: plan.name })
    ).toBeInTheDocument();
    stubAgentic(server, { plans: [plan] });
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(stale)).toBeNull());
  });

  it("says that a plan deleted elsewhere is not found, once an open form is closed", async () => {
    const user = await openPage();
    await chooseFromMenu(user, actions(), "Edit");
    const name = await screen.findByRole("textbox", { name: /^Name/ });
    await user.type(name, " typed");
    stubAgentic(server, { plans: () => agenticError(404) });
    readAgain();
    expect(await screen.findByText(stale)).toBeInTheDocument();
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue(`${plan.name} typed`);
    await user.keyboard("{Escape}");
    expect(
      await screen.findByText("Migration plan not found")
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("composes the skills, and asks for no proposed route, with every capability off", async () => {
    withoutCapabilities();
    stubAgentic(server, {
      agents: [
        {
          ...migrator,
          skills: [{ id: "3", name: "Quarkus best practices" }],
          skillCollections: [{ id: "java", name: "Java foundation" }],
        } as unknown as Agent,
      ],
      skillCollections: [
        {
          id: "java",
          name: "Java foundation",
          description: "",
          skills: [{ id: "4", name: "Jakarta namespaces" }],
        },
      ],
    });
    const proposed = recordProposedRequests(server);
    const user = await openPage("skills");
    expect(tabs()).toEqual(["Details", "Skills", "Runs"]);
    expect(
      await screen.findByRole("row", { name: /Quarkus best practices/ })
    ).toHaveTextContent("Agent: Code Migrator");
    expect(
      screen.getByRole("row", { name: /Jakarta namespaces/ })
    ).toHaveTextContent("Collection: Java foundation");
    expect(screen.queryByText("Every stage")).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Details" }));
    expect(screen.queryByText("Moves Java EE applications.")).toBeNull();
    expect(panel().queryByText("Target profiles")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Runs" }));
    expect(await screen.findByText("No plan runs yet")).toBeInTheDocument();
    proposed.stop();
    expect(proposed.sent).toEqual([]);
  });
});
