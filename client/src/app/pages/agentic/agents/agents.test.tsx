import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter } from "react-router";

import { Agent, MigrationPlan, ModelProjection } from "@app/agentic";
import {
  AgenticFixtures,
  agenticError,
  defaultReply,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { render, screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { AgentsPage } from "./agents";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
// setupTests stubs useLocation; the list's URL state needs the real one.
jest.mock("react-router", () => jest.requireActual("react-router"));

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
 * A workflow applied with kubectl (no managed label): the Hub gives it on the
 * unfiltered list only, and the plans list leaves it out.
 */
const serveUnlistedPlanUsing = (agentId: string) =>
  server.use(
    http.get("/hub/agentic/workflows", ({ request }) =>
      new URL(request.url).searchParams.has("filter")
        ? undefined
        : HttpResponse.json([
            {
              metadata: { name: "kubectl-plan" },
              spec: { stages: [{ name: "migrate", agentRef: agentId }] },
            },
          ])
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

  it("says that the agents could not be read", async () => {
    useEndpoints({ list: agenticError(403), plans: [] });
    renderPage();
    expect(await screen.findByText("Unable to load data")).toBeInTheDocument();
  });

  it("says why agents cannot use the model", async () => {
    useEndpoints({ plans: [] });
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });
    const codeMigrator = row("Code Migrator");
    expect(
      await within(codeMigrator).findByText("Anthropic Production")
    ).toBeInTheDocument();
    await userEvent.click(
      within(codeMigrator).getByRole("button", { name: "Unreachable" })
    );
    expect(
      await screen.findByText("The endpoint did not respond.")
    ).toBeInTheDocument();
  });

  it("links one skill or plan by its name, and several as a count", async () => {
    useEndpoints({
      plans: [
        plan("1", "Plan A", "1"),
        plan("2", "Plan B", "1"),
        plan("3", "Plan C", "2"),
      ],
    });
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });

    const codeMigrator = row("Code Migrator");
    // Two or more: a count opening the agent, whose Details tab lists them.
    expect(
      within(codeMigrator).getByRole("link", { name: "2 skills, 1 collection" })
    ).toHaveAttribute("href", "/agents/1");
    expect(
      await within(codeMigrator).findByRole("link", {
        name: "2 migration plans",
      })
    ).toHaveAttribute("href", "/agents/1");

    // One: its name, linked to it.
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

  it("marks an agent that is not ready, with the controller's message", async () => {
    const message = 'SkillCard "java-foundation" is not Ready';
    useEndpoints({
      list: [
        makeAgent("1", "Code Migrator", {
          readiness: { ready: false, message },
        }),
        makeAgent("2", "Test Runner", { readiness: { ready: true } }),
      ],
      plans: [],
    });
    renderPage();
    await screen.findByRole("link", { name: "Code Migrator" });
    await userEvent.click(
      within(row("Code Migrator")).getByRole("button", { name: "Not ready" })
    );
    expect(await screen.findByRole("dialog")).toHaveTextContent(message);
    expect(within(row("Test Runner")).queryByText("Not ready")).toBeNull();
  });

  it("says None for each thing an agent does not have", async () => {
    useEndpoints({
      list: [
        // No gateway, as the controller ships its default Agents.
        makeAgent("3", "Bare agent", {
          description: "",
          model: { id: "", name: "" },
        }),
      ],
      plans: [],
    });
    renderPage();
    await screen.findByRole("link", { name: "Bare agent" });
    // Description, Model, Skills and Migration plans.
    await waitFor(() =>
      expect(within(row("Bare agent")).getAllByText("None")).toHaveLength(4)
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

  describe("row menu", () => {
    const openMenu = async (name: string) => {
      const user = userEvent.setup();
      await screen.findByRole("link", { name });
      await user.click(
        within(row(name)).getByRole("button", { name: `Actions for ${name}` })
      );
      return user;
    };
    const menuItems = () =>
      screen.getAllByRole("menuitem").map((item) => item.textContent);
    const deleteItem = () => screen.getByRole("menuitem", { name: "Delete" });

    it("lists Edit, Test agent and Delete, blocked while a plan uses the agent", async () => {
      useEndpoints({ plans: [plan("1", "Plan A", "1")] });
      renderPage();
      await screen.findByRole("link", { name: "Plan A" });
      await openMenu("Code Migrator");
      expect(menuItems()).toEqual(["Edit", "Test agent", "Delete"]);
      expect(deleteItem()).toHaveAttribute("aria-disabled", "true");
      expect(deleteItem()).toHaveAccessibleDescription(
        "Used by migration plans."
      );
    });

    it("blocks Delete while an unlisted plan uses the agent", async () => {
      useEndpoints({ plans: [] });
      serveUnlistedPlanUsing("2");
      renderPage();
      await openMenu("Test Runner");
      // The page cannot show the plan, so the reason names it.
      await waitFor(() =>
        expect(deleteItem()).toHaveAccessibleDescription(
          "Used by kubectl-plan."
        )
      );
      expect(deleteItem()).toHaveAttribute("aria-disabled", "true");
    });

    it("deletes the agent that its confirmation names", async () => {
      useEndpoints({ plans: [] });
      const writes = recordAgenticWrites(server, "agents", {
        delete: defaultReply,
      });
      renderPage();
      await within(await waitFor(() => row("Test Runner"))).findByText("None");
      const user = await openMenu("Test Runner");
      await user.click(deleteItem());
      const confirm = await screen.findByRole("dialog");
      expect(confirm).toHaveTextContent(
        "Test Runner will be deleted. This action cannot be undone."
      );
      await user.click(within(confirm).getByRole("button", { name: "Delete" }));
      await waitFor(() => expect(writes.delete).toEqual(["2"]));
    });

    it("says Unavailable, and blocks Delete, when the plans cannot be read", async () => {
      useEndpoints({ plans: agenticError(403) });
      renderPage();
      await within(await waitFor(() => row("Test Runner"))).findByText(
        "Unavailable"
      );
      await openMenu("Test Runner");
      expect(deleteItem()).toHaveAttribute("aria-disabled", "true");
      expect(deleteItem()).toHaveAccessibleDescription(
        "Usage could not be checked. Try again later."
      );
    });

    it("disables Edit and Delete of an agent Konveyor manages", async () => {
      useEndpoints({
        list: [makeAgent("9", "Built-in Agent", { operatorManaged: true })],
        plans: [],
      });
      renderPage();
      await openMenu("Built-in Agent");
      const isDisabled = screen
        .getAllByRole("menuitem")
        .map((item) => item.getAttribute("aria-disabled") === "true");
      // Test agent, between them, stays.
      expect(isDisabled).toEqual([true, false, true]);
    });

    it("offers only Test agent to a user who may only start runs", async () => {
      mockGrantedScopes.all = false;
      mockGrantedScopes.scopes = ["agentic.agentruns:post"];
      useEndpoints({ plans: [] });
      renderPage();
      await openMenu("Code Migrator");
      expect(menuItems()).toEqual(["Test agent"]);
      expect(screen.queryByRole("button", { name: "Create agent" })).toBeNull();
    });

    it("is not there for a user who may only read", async () => {
      mockGrantedScopes.all = false;
      useEndpoints({ plans: [] });
      renderPage();
      await screen.findByRole("link", { name: "Code Migrator" });
      expect(
        screen.queryByRole("button", { name: /^Actions for / })
      ).toBeNull();
    });
  });
});
