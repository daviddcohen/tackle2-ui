import userEvent from "@testing-library/user-event";
import { rest } from "msw";
import { MemoryRouter } from "react-router-dom";

import { Agent, MigrationPlan, ModelProjection } from "@app/agentic";
import {
  AgenticFixtures,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
  stubAgenticError,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgentsPage } from "./agents";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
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

const makeAgent = (id: string, name: string, extra: Partial<Agent> = {}) =>
  ({
    id,
    name,
    description: `${name} description.`,
    model: { id: "1", name: "Claude 3.7 Sonnet" },
    skills: [],
    prompt: "",
    capabilities: [],
    parameters: [],
    ...extra,
  }) as Agent;

const agents = [
  makeAgent("1", "Code Migrator", {
    skills: [
      { id: "1", name: "First skill" },
      { id: "2", name: "Second skill" },
    ],
    skillCollections: [{ id: "1", name: "Java foundation" }],
  }),
  makeAgent("2", "Test Runner", {
    skills: [{ id: "6", name: "Database migration patterns" }],
  }),
];

const models = [
  {
    id: "1",
    name: "Claude 3.7 Sonnet",
    provider: { id: "1", name: "Anthropic Production" },
    model: "claude",
    verificationStatus: "unreachable",
    statusReason: "The endpoint did not respond.",
    isOrganizationDefault: true,
  },
] as ModelProjection[];

const plan = (id: string, name: string, agentId: string) =>
  ({
    id,
    name,
    description: "",
    stages: [
      { id: `${id}-1`, name: "Migrate", order: 1, agent: { id: agentId } },
    ],
  }) as unknown as MigrationPlan;

const useEndpoints = ({
  list = agents,
  plans,
}: {
  list?: AgenticFixtures["agents"];
  plans: AgenticFixtures["plans"];
}) => stubAgentic(server, { agents: list, models, plans });

/**
 * Serves a workflow applied with kubectl (no managed label) on the
 * unfiltered list only, as the Hub does: the plans list leaves it out.
 */
const serveUnlistedPlanUsing = (agentId: string) =>
  server.use(
    rest.get("/hub/agentic/workflows", (req, res, ctx) =>
      req.url.searchParams.get("filter") == null
        ? res(
            ctx.json([
              {
                metadata: { name: "kubectl-plan" },
                spec: { stages: [{ name: "migrate", agentRef: agentId }] },
              },
            ])
          )
        : undefined
    )
  );

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/agents"]}>
      <AgentsPage />
    </MemoryRouter>
  );

const row = (name: string) =>
  screen.getByRole("link", { name }).closest("tr") as HTMLElement;

describe("AgentsPage", () => {
  afterEach(() => {
    mockGrantedScopes.all = true;
    mockGrantedScopes.scopes = [];
  });

  it("renders the header, the model with its provider and the plans count", async () => {
    useEndpoints({
      plans: [
        plan("1", "Plan A", "1"),
        plan("2", "Plan B", "1"),
        plan("3", "Plan C", "2"),
      ],
    });
    renderPage();
    expect(
      screen.getByText(
        "Agents run the stages of a migration plan. Each agent uses one model and a set of skills."
      )
    ).toBeInTheDocument();
    await screen.findByRole("link", { name: "Code Migrator" });

    const codeMigrator = row("Code Migrator");
    expect(
      await within(codeMigrator).findByText("Anthropic Production")
    ).toBeInTheDocument();
    expect(
      within(codeMigrator).getByLabelText("Model unavailable")
    ).toBeInTheDocument();
    expect(
      within(codeMigrator).getByRole("link", { name: "2 skills, 1 collection" })
    ).toBeInTheDocument();
    expect(
      await within(codeMigrator).findByRole("link", {
        name: "2 migration plans",
      })
    ).toHaveAttribute("href", "/agents/1");

    const testRunner = row("Test Runner");
    expect(
      within(testRunner).getByRole("link", {
        name: "Database migration patterns",
      })
    ).toHaveAttribute("href", "/skills/6");
    expect(
      within(testRunner).getByRole("link", { name: "Plan C" })
    ).toHaveAttribute("href", "/migration-plans/3");
  });

  it("does not mark a model whose provider the Hub does not probe", async () => {
    // Ready with reason VerificationSkipped: not verified, but usable.
    stubAgentic(server, {
      agents,
      models: [{ ...models[0], verificationStatus: "notVerified" }],
      plans: [],
    });
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });
    const codeMigrator = row("Code Migrator");
    expect(
      await within(codeMigrator).findByText("Anthropic Production")
    ).toBeInTheDocument();
    expect(
      within(codeMigrator).queryByLabelText("Model unavailable")
    ).toBeNull();
  });

  it("marks an agent the Hub reports not Ready, with the controller's message", async () => {
    const user = userEvent.setup();
    stubAgentic(server, {
      agents: [
        makeAgent("1", "Code Migrator", {
          readiness: {
            ready: false,
            message: 'SkillCard "java-foundation" is not Ready',
          },
        }),
        makeAgent("2", "Test Runner", { readiness: { ready: true } }),
        // Not reported yet (no Ready condition for the current spec).
        makeAgent("3", "Proposer"),
      ],
      models,
      plans: [],
    });
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });

    const marker = within(row("Code Migrator")).getByRole("img", {
      name: 'This agent is not ready. SkillCard "java-foundation" is not Ready',
    });
    // Focusable, so the tooltip opens from the keyboard too.
    expect(marker).toHaveAttribute("tabindex", "0");
    await user.hover(marker);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("This agent is not ready");
    expect(tooltip).toHaveTextContent(
      'SkillCard "java-foundation" is not Ready'
    );

    for (const name of ["Test Runner", "Proposer"]) {
      expect(
        within(row(name)).queryByRole("img", { name: /not ready/ })
      ).toBeNull();
    }
  });

  it("has one named header per column, Row actions included", async () => {
    useEndpoints({ plans: [] });
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });
    const headers = within(
      screen.getByRole("grid", { name: "Agents table" })
    ).getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      "Name",
      "Description",
      "Model",
      "Skills",
      "Migration plans",
      "Row actions",
    ]);
    expect(within(row("Code Migrator")).getAllByRole("cell")).toHaveLength(
      headers.length
    );
  });

  it("has no Description column without entity descriptions", async () => {
    withCapabilities({ entityDescriptions: false });
    useEndpoints({ plans: [] });
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });
    const headers = within(
      screen.getByRole("grid", { name: "Agents table" })
    ).getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      "Name",
      "Model",
      "Skills",
      "Migration plans",
      "Row actions",
    ]);
    expect(
      within(row("Code Migrator")).queryByText("Code Migrator description.")
    ).toBeNull();
    expect(within(row("Code Migrator")).getAllByRole("cell")).toHaveLength(
      headers.length
    );
  });

  it("says None only once the plans are known", async () => {
    useEndpoints({ plans: [] });
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });
    expect(
      await within(row("Code Migrator")).findByText("None")
    ).toBeInTheDocument();
  });

  it("says None for an empty description and no skills", async () => {
    useEndpoints({
      list: [makeAgent("3", "Bare agent", { description: "" })],
      plans: [plan("1", "Plan A", "3")],
    });
    renderPage();
    await screen.findByRole("link", { name: "Bare agent" });
    const bare = row("Bare agent");
    expect(
      await within(bare).findByRole("link", { name: "Plan A" })
    ).toBeInTheDocument();
    // Description and Skills.
    expect(within(bare).getAllByText("None")).toHaveLength(2);
  });

  it("says None for an agent with no model", async () => {
    // An Agent with no gateway, as the controller ships its default Agents.
    useEndpoints({
      list: [
        makeAgent("3", "Modelless agent", { model: { id: "", name: "" } }),
      ],
      plans: [],
    });
    renderPage();
    await screen.findByRole("link", { name: "Modelless agent" });
    const headers = within(
      screen.getByRole("grid", { name: "Agents table" })
    ).getAllByRole("columnheader");
    const modelColumn = headers.findIndex(
      (header) => header.textContent === "Model"
    );
    const modelCell = within(row("Modelless agent")).getAllByRole("cell")[
      modelColumn
    ];
    expect(modelCell).toHaveTextContent(/^None$/);
    expect(within(modelCell).queryByText("Loading")).toBeNull();
  });

  it("shows Unavailable, not None, when the plans fail to load", async () => {
    useEndpoints({
      plans: agenticError(500),
    });
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });
    expect(
      await within(row("Code Migrator")).findByText("Unavailable", undefined, {
        timeout: 5000,
      })
    ).toBeInTheDocument();
    expect(within(row("Code Migrator")).queryByText("None")).toBeNull();
  });

  it("does not look verified when the models fail to load", async () => {
    useEndpoints({ plans: [] });
    stubAgenticError(server, "models", 500);
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });
    expect(
      await within(row("Code Migrator")).findByText(
        "Provider and status unavailable",
        undefined,
        { timeout: 5000 }
      )
    ).toBeInTheDocument();
  });

  it("holds the provider's place while the models load", async () => {
    useEndpoints({ plans: [] });
    // On the Hub an Agent's model name comes from the Gateways list, which
    // the Models read shares; hold the providers the Models read joins.
    stubAgenticPending(server, "providers");
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });
    const codeMigrator = row("Code Migrator");
    await within(codeMigrator).findAllByText("None");
    expect(within(codeMigrator).getByText("Claude 3.7 Sonnet")).toBeVisible();
    expect(within(codeMigrator).getByText("Loading")).toBeInTheDocument();
    expect(within(codeMigrator).queryByText("Anthropic Production")).toBeNull();
    expect(
      within(codeMigrator).queryByText("Provider and status unavailable")
    ).toBeNull();
  });

  it("spans the empty state across the columns it shows", async () => {
    withCapabilities({ entityDescriptions: false });
    useEndpoints({ list: [], plans: [] });
    renderPage();
    await screen.findByText("No agents yet");
    const grid = screen.getByRole("grid", { name: "Agents table" });
    expect(within(grid).getByRole("cell")).toHaveAttribute(
      "colspan",
      String(within(grid).getAllByRole("columnheader").length)
    );
  });

  it("offers Create agent in the empty state", async () => {
    useEndpoints({ list: [], plans: [] });
    renderPage();
    expect(await screen.findByText("No agents yet")).toBeInTheDocument();
    expect(
      screen.getByText("Create an agent to run migration plan stages.")
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Create agent" })
    ).toHaveLength(2);
  });

  it("is read-only without the agent write scopes", async () => {
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = ["agentic.agents:get"];
    useEndpoints({ list: [], plans: [] });
    renderPage();
    expect(await screen.findByText("No agents yet")).toBeInTheDocument();
    expect(
      screen.getByText("Agents appear here once they are created.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create agent" })).toBeNull();
  });

  describe("row menu", () => {
    const openMenu = async (name: string) => {
      const user = userEvent.setup();
      await screen.findByRole("link", { name });
      await user.click(
        within(row(name)).getByRole("button", { name: "Kebab toggle" })
      );
      return user;
    };
    const menuItems = () =>
      screen.getAllByRole("menuitem").map((item) => item.textContent);

    it("lists Edit, Test agent, then Delete, blocked while a plan uses the agent", async () => {
      useEndpoints({ plans: [plan("1", "Plan A", "1")] });
      renderPage();
      await screen.findByRole("link", { name: "Plan A" });
      const user = await openMenu("Code Migrator");
      expect(menuItems()).toEqual(["Edit", "Test agent", "Delete"]);
      const del = screen.getByRole("menuitem", { name: "Delete" });
      expect(del).toHaveAttribute("aria-disabled", "true");
      expect(del).not.toHaveClass("pf-m-danger");
      // The reason is the item's description and its tooltip on hover.
      expect(del).toHaveAccessibleDescription(
        "Used by 1 migration plan. Remove it from its stages before deleting it."
      );
      await user.hover(del);
      expect(
        await screen.findByText(
          "Used by 1 migration plan. Remove it from its stages before deleting it.",
          { selector: '[role="tooltip"] *' }
        )
      ).toBeInTheDocument();
    });

    it("enables Delete only once the plans show the agent is unused", async () => {
      useEndpoints({ plans: [] });
      renderPage();
      await within(await waitFor(() => row("Test Runner"))).findByText("None");
      await openMenu("Test Runner");
      expect(
        screen.getByRole("menuitem", { name: "Delete" })
      ).not.toHaveAttribute("aria-disabled", "true");
    });

    it("blocks Delete while a plan the plans list leaves out uses the agent, and names it", async () => {
      useEndpoints({ plans: [] });
      serveUnlistedPlanUsing("2");
      renderPage();
      // The listed plans do not use it: its usage reads None.
      await within(await waitFor(() => row("Test Runner"))).findByText("None");
      await openMenu("Test Runner");
      await waitFor(() =>
        expect(
          screen.getByRole("menuitem", { name: "Delete" })
        ).toHaveAccessibleDescription(
          "Used by kubectl-plan, a migration plan created outside the Hub that the Migration plans list does not show. Remove the agent from its stages before deleting it."
        )
      );
      expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
    });

    it("counts the listed plans and names the unlisted ones when both use the agent", async () => {
      useEndpoints({ plans: [plan("1", "Plan A", "1")] });
      server.use(
        rest.get("/hub/agentic/workflows", (req, res, ctx) =>
          req.url.searchParams.get("filter") == null
            ? res(
                ctx.json([
                  {
                    metadata: {
                      name: "plan-a",
                      labels: { "konveyor.io/managed": "true" },
                    },
                    spec: { stages: [{ name: "migrate", agentRef: "1" }] },
                  },
                  {
                    metadata: { name: "kubectl-plan" },
                    spec: { stages: [{ name: "migrate", agentRef: "1" }] },
                  },
                ])
              )
            : undefined
        )
      );
      renderPage();
      await screen.findByRole("link", { name: "Plan A" });
      await openMenu("Code Migrator");
      await waitFor(() =>
        expect(
          screen.getByRole("menuitem", { name: "Delete" })
        ).toHaveAccessibleDescription(
          "Used by 1 migration plan and by kubectl-plan, created outside the Hub, which the Migration plans list does not show. Remove the agent from their stages before deleting it."
        )
      );
    });

    it("confirms a delete by naming the agent and the consequence", async () => {
      useEndpoints({ plans: [] });
      renderPage();
      await within(await waitFor(() => row("Test Runner"))).findByText("None");
      const user = await openMenu("Test Runner");
      await user.click(screen.getByRole("menuitem", { name: "Delete" }));
      const confirm = await screen.findByRole("dialog");
      expect(
        within(confirm).getByRole("heading", { name: "Delete agent?" })
      ).toBeInTheDocument();
      expect(confirm).toHaveTextContent(
        "Test Runner will be deleted. It can no longer be assigned to migration plan stages. This action cannot be undone."
      );
    });

    it("blocks Delete when usage could not be checked", async () => {
      useEndpoints({ plans: agenticError(500) });
      renderPage();
      await within(await waitFor(() => row("Test Runner"))).findByText(
        "Unavailable",
        undefined,
        { timeout: 5000 }
      );
      const user = await openMenu("Test Runner");
      const del = screen.getByRole("menuitem", { name: "Delete" });
      expect(del).toHaveAttribute("aria-disabled", "true");
      expect(del).toHaveAccessibleDescription(
        "Usage could not be checked. Try again later."
      );
      await user.hover(del);
      expect(
        await screen.findByText(
          "Usage could not be checked. Try again later.",
          { selector: '[role="tooltip"] *' }
        )
      ).toBeInTheDocument();
    });

    it("disables Edit and Delete of an operator-managed agent", async () => {
      useEndpoints({
        list: [makeAgent("9", "Built-in Agent", { operatorManaged: true })],
        plans: [],
      });
      renderPage();
      await openMenu("Built-in Agent");
      expect(screen.getByRole("menuitem", { name: "Edit" })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
      expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
      expect(
        screen.getByRole("menuitem", { name: "Test agent" })
      ).not.toHaveAttribute("aria-disabled", "true");
    });

    it("releases Test agent once a later read of the list reports the agent Ready", async () => {
      const reason = 'Gateway "aws-bedrock" is not Ready';
      let isReady = false;
      useEndpoints({
        list: () =>
          agents.map((agent) =>
            agent.name === "Test Runner"
              ? {
                  ...agent,
                  readiness: isReady
                    ? { ready: true }
                    : { ready: false, message: reason },
                }
              : agent
          ),
        plans: [],
      });
      renderPage();
      const user = await openMenu("Test Runner");
      await user.click(screen.getByRole("menuitem", { name: "Test agent" }));
      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByRole("heading", {
          name: /Test Runner is not ready/,
        })
      ).toBeInTheDocument();

      // The list's next read (it polls while an agent is not Ready).
      isReady = true;
      window.dispatchEvent(new Event("focus"));
      await waitFor(() =>
        expect(
          within(dialog).queryByRole("heading", {
            name: /Test Runner is not ready/,
          })
        ).toBeNull()
      );
    });

    it("offers only Test agent with the agent run scope alone", async () => {
      mockGrantedScopes.all = false;
      mockGrantedScopes.scopes = ["agentic.agentruns:post"];
      useEndpoints({ plans: [] });
      renderPage();
      await openMenu("Code Migrator");
      expect(menuItems()).toEqual(["Test agent"]);
    });

    it("returns focus to the row kebab when Edit, Test agent or Delete closes", async () => {
      const user = userEvent.setup();
      useEndpoints({ plans: [] });
      renderPage();
      await within(await waitFor(() => row("Test Runner"))).findByText("None");
      const toggle = within(row("Test Runner")).getByRole("button", {
        name: "Kebab toggle",
      });
      for (const item of ["Edit", "Test agent", "Delete"]) {
        await chooseFromMenu(user, toggle, item);
        await screen.findByRole("dialog");
        await user.keyboard("{Escape}");
        // The test modal returns focus once it has faded out.
        await waitFor(() => expect(toggle).toHaveFocus());
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      }
    });

    it("moves focus to Create agent once a delete is confirmed", async () => {
      const user = userEvent.setup();
      useEndpoints({ plans: [] });
      const writes = recordAgenticWrites(server, "agents", {
        delete: defaultReply,
      });
      renderPage();
      await within(await waitFor(() => row("Test Runner"))).findByText("None");
      await chooseFromMenu(
        user,
        within(row("Test Runner")).getByRole("button", {
          name: "Kebab toggle",
        }),
        "Delete"
      );
      const dialog = await screen.findByRole("dialog");
      within(dialog).getByRole("button", { name: "Delete" }).focus();
      await user.keyboard("{Enter}");
      expect(
        screen.getByRole("button", { name: "Create agent" })
      ).toHaveFocus();
      await waitFor(() => expect(writes.delete).toEqual(["2"]));
    });

    it("has no actions column without any write scope", async () => {
      mockGrantedScopes.all = false;
      mockGrantedScopes.scopes = ["agentic.agents:get"];
      useEndpoints({ plans: [] });
      renderPage();
      await screen.findByRole("link", { name: "Code Migrator" });
      expect(screen.queryByRole("button", { name: "Kebab toggle" })).toBeNull();
    });
  });
});
