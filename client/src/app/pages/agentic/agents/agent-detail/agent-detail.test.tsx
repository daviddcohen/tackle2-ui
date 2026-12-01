import userEvent from "@testing-library/user-event";
import { rest } from "msw";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { Agent, MigrationPlan } from "@app/agentic";
import { hub } from "@app/api/rest";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  AgenticError,
  agenticError,
  recordAgenticWrites,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import {
  createMockNotifications,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import AgentDetail from "./agent-detail";

// setupTests stubs useLocation; the tabs live in the URL, so they need the real one.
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
  description: "Migrates code.",
  model: { id: "1", name: "Approved Model" },
  skills: [],
  prompt: "Migrate.",
  capabilities: [],
  parameters: [
    { name: "p", type: "string", description: "" },
    { name: "p", type: "number", description: "" },
  ],
};

const planUsingAgent = {
  id: "1",
  name: "Plan A",
  description: "",
  stages: [
    {
      id: "s1",
      name: "Stage 1",
      order: 1,
      agent: { id: "7", name: "Code Migrator" },
    },
  ],
} as unknown as MigrationPlan;

/** The agent (served by id), or the failure its read gets. */
const useEndpoints = ({
  detail,
  plans = [],
}: {
  detail: Agent | AgenticError;
  plans?: MigrationPlan[];
}) => {
  stubAgentic(server, {
    agents: detail instanceof AgenticError ? detail : [detail],
    plans,
    planRuns: [],
    agentTestRuns: [],
    models: [],
  });
  server.use(
    rest.get(hub`/applications`, (_req, res, ctx) => res(ctx.json([])))
  );
};

const renderAt = (id: string, notifications = createMockNotifications()) => {
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter initialEntries={[`/agents/${id}`]}>
        <Routes>
          <Route path={DevPaths.agentDetails} element={<AgentDetail />} />
        </Routes>
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return notifications;
};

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

describe("AgentDetail", () => {
  afterEach(() => {
    mockGrantedScopes.all = true;
    mockGrantedScopes.scopes = [];
  });

  it("shows a not-found page (not the list empty state) for a 404", async () => {
    useEndpoints({
      detail: agenticError(404, "Agent not found"),
    });
    renderAt("99999");
    expect(
      await screen.findByText("agentic.agent.notFoundTitle")
    ).toBeInTheDocument();
    expect(screen.queryByText("agentic.agent.emptyTitle")).toBeNull();
    expect(screen.queryByText("message.unableToConnect")).toBeNull();
  });

  it("shows the API error state (not not-found) for a 503", async () => {
    useEndpoints({
      detail: agenticError(503),
    });
    renderAt("7");
    expect(
      await screen.findByText("message.unableToConnect", undefined, {
        timeout: 5000,
      })
    ).toBeInTheDocument();
    expect(screen.queryByText("agentic.agent.notFoundTitle")).toBeNull();
  });

  it("disables Delete while a Plan uses the Agent", async () => {
    const user = userEvent.setup();
    useEndpoints({
      detail: agent,
      plans: [planUsingAgent],
    });
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    // The tab set has an accessible name, on the tablist itself.
    expect(
      screen.getByRole("tablist", { name: "agentic.agentDetail.tabsLabel" })
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "agentic.common.actions" })
    );
    await waitFor(() =>
      expect(
        screen.getByRole("menuitem", { name: "actions.delete" })
      ).toHaveAttribute("aria-disabled", "true")
    );
  });

  it("disables Delete while a plan the plans list leaves out uses the Agent", async () => {
    const user = userEvent.setup();
    useEndpoints({ detail: agent, plans: [] });
    serveUnlistedPlanUsing("7");
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    await user.click(
      screen.getByRole("button", { name: "agentic.common.actions" })
    );
    const del = screen.getByRole("menuitem", { name: "actions.delete" });
    expect(del).toHaveAttribute("aria-disabled", "true");
    // In use, not merely unchecked while the plans load.
    await user.hover(del);
    expect(
      await screen.findByText("agentic.agent.deleteInUseUnlisted", {
        selector: '[role="tooltip"] *',
      })
    ).toBeInTheDocument();
  });

  it("surfaces the server's message when a delete is rejected", async () => {
    const user = userEvent.setup();
    useEndpoints({ detail: agent });
    recordAgenticWrites(server, "agents", {
      delete: agenticError(409, 'Agent "Code Migrator" is used by 1 Plan(s).'),
    });
    const notifications = renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    await user.click(
      screen.getByRole("button", { name: "agentic.common.actions" })
    );
    await user.click(screen.getByRole("menuitem", { name: "actions.delete" }));
    await user.click(screen.getByRole("button", { name: "actions.delete" }));
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: 'Agent "Code Migrator" is used by 1 Plan(s).',
        variant: "danger",
      })
    );
  });

  it("offers no Edit/Delete without the Agent write scopes", async () => {
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = ["agentic.agents:get"];
    useEndpoints({ detail: agent });
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    expect(
      screen.queryByRole("button", {
        name: "agentic.common.actions",
      })
    ).toBeNull();
  });

  it("lists Edit, Test agent and Delete, and opens the test modal", async () => {
    const user = userEvent.setup();
    useEndpoints({ detail: agent });
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    expect(screen.getByText("Migrates code.")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "agentic.common.actions" })
    );
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["actions.edit", "agentic.agent.test", "actions.delete"]);
    await user.click(
      screen.getByRole("menuitem", { name: "agentic.agent.test" })
    );
    expect(
      await screen.findByRole("heading", { name: "agentic.agent.test" })
    ).toBeInTheDocument();
  });

  it("returns focus to Actions when Edit, Test agent or Delete closes", async () => {
    const user = userEvent.setup();
    useEndpoints({ detail: agent });
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    const toggle = screen.getByRole("button", {
      name: "agentic.common.actions",
    });
    // Delete is enabled once the plans show that none uses the agent.
    await user.click(toggle);
    await waitFor(() =>
      expect(
        screen.getByRole("menuitem", { name: "actions.delete" })
      ).not.toHaveAttribute("aria-disabled", "true")
    );
    await user.click(toggle);
    for (const item of [
      "actions.edit",
      "agentic.agent.test",
      "actions.delete",
    ]) {
      await chooseFromMenu(user, toggle, item);
      await screen.findByRole("dialog");
      await user.keyboard("{Escape}");
      // A modal that fades out returns focus once it is gone.
      await waitFor(() => expect(toggle).toHaveFocus());
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });

  it("offers only Test agent with the agent run scope alone", async () => {
    const user = userEvent.setup();
    mockGrantedScopes.all = false;
    mockGrantedScopes.scopes = ["agentic.agents:get", "agentic.agentruns:post"];
    useEndpoints({ detail: agent });
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    await user.click(
      screen.getByRole("button", { name: "agentic.common.actions" })
    );
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["agentic.agent.test"]);
  });

  it("disables Edit and Delete of an operator-managed agent", async () => {
    const user = userEvent.setup();
    useEndpoints({
      detail: { ...agent, operatorManaged: true },
    });
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    await user.click(
      screen.getByRole("button", { name: "agentic.common.actions" })
    );
    for (const name of ["actions.edit", "actions.delete"]) {
      expect(screen.getByRole("menuitem", { name })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
    }
  });

  it("keeps Delete disabled until the plans show the agent is unused", async () => {
    const user = userEvent.setup();
    stubAgentic(server, {
      agents: [agent],
      plans: agenticError(500),
      planRuns: [],
      agentTestRuns: [],
    });
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    await user.click(
      screen.getByRole("button", { name: "agentic.common.actions" })
    );
    expect(
      screen.getByRole("menuitem", { name: "actions.delete" })
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("reads the agent's runs only once the Runs tab opens", async () => {
    const reads: string[] = [];
    stubAgentic(server, {
      agents: [agent],
      plans: [],
      models: [],
      planRuns: () => {
        reads.push("planRuns");
        return [];
      },
      agentTestRuns: () => {
        reads.push("agentTestRuns");
        return [];
      },
    });
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    expect(
      await screen.findByText("agentic.agentDetail.notUsedInPlans")
    ).toBeInTheDocument();
    expect(reads).toEqual([]);

    await userEvent.click(
      screen.getByRole("tab", { name: "agentic.agentDetail.tabRuns" })
    );
    await waitFor(() =>
      expect([...reads].sort()).toEqual(["agentTestRuns", "planRuns"])
    );
  });

  it("shows no description without entity descriptions", async () => {
    withCapabilities({ entityDescriptions: false });
    useEndpoints({ detail: agent });
    renderAt("7");
    await screen.findByRole("heading", { name: "Code Migrator" });
    expect(screen.queryByText("Migrates code.")).toBeNull();
  });

  describe("Details tab", () => {
    const sparse: Agent = {
      ...agent,
      prompt: "",
      parameters: [],
      capabilities: [],
    };

    it("says None and shows the section empty states for a sparse agent", async () => {
      useEndpoints({ detail: sparse });
      renderAt("7");
      await screen.findByRole("heading", { name: "Code Migrator" });
      // Skills, Skill collections, Capabilities; created and updated are unknown.
      expect(screen.getAllByText("terms.none")).toHaveLength(3);
      expect(screen.getAllByText("agentic.common.unavailable")).toHaveLength(2);
      expect(
        screen.queryByText("agentic.agent.skillCollectionsHelp")
      ).toBeNull();
      expect(
        screen.getByText("agentic.agentDetail.noPersonaPrompt")
      ).toBeInTheDocument();
      expect(
        screen.getByText("agentic.agentDetail.noParameters")
      ).toBeInTheDocument();
      expect(
        await screen.findByText("agentic.agentDetail.notUsedInPlans")
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "agentic.agentDetail.usedInPlans" })
      ).toBeInTheDocument();
    });

    it("says None for an agent with no model", async () => {
      // An Agent with no gateway, as the controller ships its default Agents.
      useEndpoints({ detail: { ...agent, model: { id: "", name: "" } } });
      renderAt("7");
      await screen.findByRole("heading", { name: "Code Migrator" });
      const terms = screen.getAllByRole("term");
      const modelFact = terms.findIndex(
        (term) => term.textContent === "agentic.agent.model"
      );
      expect(screen.getAllByRole("definition")[modelFact]).toHaveTextContent(
        /^terms\.none$/
      );
    });

    it("hides the Capabilities fact when the server stores no capabilities", async () => {
      withCapabilities({ agentCapabilities: false });
      useEndpoints({
        detail: { ...sparse, capabilities: ["Code transformation"] },
      });
      renderAt("7");
      await screen.findByRole("heading", { name: "Code Migrator" });
      expect(screen.queryByText("Code transformation")).toBeNull();
      expect(screen.queryByText("agentic.agent.capabilities")).toBeNull();
      // Skills and Skill collections read None; created and updated
      // Unavailable.
      expect(screen.getAllByText("terms.none")).toHaveLength(2);
      expect(screen.getAllByText("agentic.common.unavailable")).toHaveLength(2);
    });

    it("lists the skills, collections, parameters and plans using the agent", async () => {
      useEndpoints({
        detail: {
          ...agent,
          skills: [{ id: "3", name: "Skill A" }],
          skillCollections: [{ id: "4", name: "Collection B" }],
          capabilities: ["Code transformation"],
          parameters: [
            {
              name: "instructions",
              type: "string",
              description: "Optional.",
            },
          ],
        },
        plans: [planUsingAgent],
      });
      renderAt("7");
      await screen.findByRole("heading", { name: "Code Migrator" });
      expect(screen.getByRole("link", { name: "Skill A" })).toHaveAttribute(
        "href",
        "/skills/3"
      );
      expect(
        screen.getByRole("link", { name: "Collection B" })
      ).toHaveAttribute("href", "/skills/collections/4");
      expect(
        screen.getByText("agentic.agent.skillCollectionsHelp")
      ).toBeInTheDocument();
      expect(screen.getByText("Code transformation")).toBeInTheDocument();
      expect(screen.getByText("instructions")).toBeInTheDocument();
      expect(
        await screen.findByRole("heading", {
          name: "agentic.agentDetail.usedInPlansCount",
        })
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Plan A" })).toHaveAttribute(
        "href",
        "/migration-plans/1"
      );
      // Stages are numbered, as on the skill page.
      const planRow = screen.getByRole("row", { name: /Plan A/ });
      expect(planRow).toHaveTextContent("agentic.plan.stageTitle");
      expect(planRow).not.toHaveTextContent(/Stage 1$/);
    });

    it("never says the agent is unused when the plans fail to load", async () => {
      stubAgentic(server, {
        agents: [sparse],
        plans: agenticError(500),
        planRuns: [],
        agentTestRuns: [],
        models: [],
      });
      renderAt("7");
      await screen.findByRole("heading", { name: "Code Migrator" });
      expect(
        await screen.findByText("message.unableToConnect", undefined, {
          timeout: 5000,
        })
      ).toBeInTheDocument();
      expect(
        screen.queryByText("agentic.agentDetail.notUsedInPlans")
      ).toBeNull();
    });
  });
});
