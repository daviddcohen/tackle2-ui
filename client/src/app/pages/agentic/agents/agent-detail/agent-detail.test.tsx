import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter, Route, Routes } from "react-router";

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
import { chooseFromMenu } from "@app/test-config/menu-keyboard";
import {
  act,
  createMockNotifications,
  render,
  screen,
  waitFor,
  within,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import AgentDetail from "./agent-detail";

// setupTests stubs useLocation; the tabs live in the URL, so they need the real one.
jest.mock("react-router", () => jest.requireActual("react-router"));

const mockGrantedScopes = { canWrite: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  // The scope to start test runs is always granted.
  useHasSomeScopes: (scopes: string[]) =>
    mockGrantedScopes.canWrite || scopes.includes("agentic.agentruns:post"),
}));

const agent: Agent = {
  id: "7",
  name: "Code Migrator",
  description: "Migrates code.",
  model: { id: "1", name: "Approved Model" },
  skills: [],
  prompt: "Migrate.",
  capabilities: [],
  parameters: [],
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
  plans?: MigrationPlan[] | AgenticError;
}) => {
  stubAgentic(server, {
    agents: detail instanceof AgenticError ? detail : [detail],
    plans,
    planRuns: [],
    agentTestRuns: [],
    models: [
      {
        id: "1",
        name: "Approved Model",
        provider: { id: "1", name: "Provider" },
        model: "model-id",
        verificationStatus: "verified",
        isOrganizationDefault: false,
      },
    ],
  });
  server.use(http.get(hub`/applications`, () => HttpResponse.json([])));
};

const actions = () =>
  screen.getByRole("button", { name: "agentic.common.actions" });

const renderPage = () => {
  const notifications = createMockNotifications();
  render(
    <NotificationsContext.Provider value={notifications}>
      <MemoryRouter initialEntries={["/agents/7"]}>
        <Routes>
          <Route path={DevPaths.agentDetails} element={<AgentDetail />} />
        </Routes>
      </MemoryRouter>
    </NotificationsContext.Provider>
  );
  return notifications;
};

describe("AgentDetail", () => {
  beforeEach(() => {
    mockGrantedScopes.canWrite = true;
  });

  it("says that the agent was not found", async () => {
    useEndpoints({ detail: agenticError(404, "Agent not found") });
    renderPage();
    expect(
      await screen.findByText("agentic.agent.notFoundTitle")
    ).toBeInTheDocument();
  });

  it("surfaces the server's message when a delete is rejected", async () => {
    const user = userEvent.setup();
    useEndpoints({ detail: agent });
    recordAgenticWrites(server, "agents", {
      delete: agenticError(
        403,
        "Required scope not granted: agentic.agents:DELETE"
      ),
    });
    const notifications = renderPage();
    await screen.findByRole("heading", { name: "Code Migrator" });
    await user.click(actions());
    await user.click(screen.getByRole("menuitem", { name: "actions.delete" }));
    await user.click(screen.getByRole("button", { name: "actions.delete" }));
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Required scope not granted: agentic.agents:DELETE",
        variant: "danger",
      })
    );
  });

  it("offers Edit, Test agent and Delete, blocked while a plan uses the agent", async () => {
    const user = userEvent.setup();
    useEndpoints({ detail: agent, plans: [planUsingAgent] });
    renderPage();
    await screen.findByRole("link", { name: "Plan A" });
    await user.click(actions());
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["actions.edit", "agentic.agent.test", "actions.delete"]);
    const del = screen.getByRole("menuitem", { name: "actions.delete" });
    expect(del).toHaveAttribute("aria-disabled", "true");
    await user.hover(del);
    expect(
      await screen.findByText("agentic.agent.deleteInUse")
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("menuitem", { name: "agentic.agent.test" })
    );
    expect(
      await screen.findByRole("heading", { name: "agentic.agent.testTitle" })
    ).toBeInTheDocument();
  });

  it("shows an error and blocks Delete when the plans cannot be read", async () => {
    useEndpoints({ detail: agent, plans: agenticError(403) });
    renderPage();
    const plans = await screen.findByRole("grid", {
      name: "agentic.agentDetail.usedInPlans",
    });
    expect(
      await within(plans).findByRole("rowgroup", { name: "Table error" })
    ).toBeInTheDocument();
    await userEvent.click(actions());
    expect(
      screen.getByRole("menuitem", { name: "actions.delete" })
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("offers only Test agent without the scopes to write agents", async () => {
    mockGrantedScopes.canWrite = false;
    useEndpoints({ detail: agent });
    renderPage();
    await screen.findByRole("heading", { name: "Code Migrator" });
    await userEvent.click(actions());
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["agentic.agent.test"]);
  });

  it("disables only Delete of an agent Konveyor manages", async () => {
    useEndpoints({ detail: { ...agent, operatorManaged: true } });
    renderPage();
    await screen.findByRole("heading", { name: "Code Migrator" });
    await userEvent.click(actions());
    const item = (name: string) => screen.getByRole("menuitem", { name });
    expect(item("actions.edit")).not.toHaveAttribute("aria-disabled", "true");
    expect(item("actions.delete")).toHaveAttribute("aria-disabled", "true");
  });

  it("says None for each empty fact and section, and why the agent is not ready", async () => {
    const message = 'SkillCard "custom-skill" is not Ready';
    useEndpoints({
      detail: {
        ...agent,
        model: { id: "", name: "" },
        prompt: "",
        readiness: { ready: false, message },
      },
    });
    renderPage();
    expect(await screen.findByText(message)).toBeInTheDocument();
    // Model, Skills, Skill collections, Capabilities; Persona prompt,
    // Parameters and Used in migration plans.
    await waitFor(() =>
      expect(screen.getAllByText("terms.none")).toHaveLength(7)
    );
  });

  it("shows the models, prompt, skills, collections, parameters and plans using the agent", async () => {
    useEndpoints({
      detail: {
        ...agent,
        otherModels: [{ id: "second-model", name: "second-model" }],
        skills: [{ id: "3", name: "Skill A" }],
        skillCollections: [{ id: "4", name: "Collection B" }],
        capabilities: ["Code transformation"],
        parameters: [
          { name: "instructions", type: "string", description: "" },
          { name: "java", type: "string", description: "", required: true },
        ],
      },
      plans: [planUsingAgent],
    });
    renderPage();
    for (const [name, href] of [
      ["Skill A", "/skills/3"],
      ["Collection B", "/skills/collections/4"],
      ["Plan A", "/migration-plans/1"],
    ]) {
      expect(await screen.findByRole("link", { name })).toHaveAttribute(
        "href",
        href
      );
    }
    for (const text of [
      "Migrates code.",
      "Approved Model",
      "second-model",
      "Migrate.",
      "Code transformation",
    ]) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    // Only a required parameter says so.
    for (const name of [
      "instructions",
      "java (agentic.agent.parameterRequired)",
    ]) {
      expect(screen.getByRole("cell", { name })).toBeInTheDocument();
    }
  });

  it("keeps what was typed in Edit when the agent is deleted elsewhere", async () => {
    const user = userEvent.setup();
    let isDeleted = false;
    let failures = 0;
    useEndpoints({ detail: agent });
    stubAgentic(server, {
      agents: ({ id }) => {
        if (id == null || !isDeleted) return [agent];
        failures += 1;
        return agenticError(404);
      },
    });
    recordAgenticWrites(server, "agents", {
      update: agenticError(404, "NotFound"),
    });
    const notifications = renderPage();
    await screen.findByRole("heading", { level: 1, name: agent.name });
    await chooseFromMenu(user, actions(), "actions.edit");
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByDisplayValue(agent.description);
    await user.type(field, " typed");

    isDeleted = true;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(failures).toBe(1));
    await act(async () => {});
    const save = within(dialog).getByRole("button", { name: "actions.save" });
    // Leaving the field validates it, and Save is off meanwhile.
    act(() => save.focus());
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "agentic.agent.updateFailed" })
      )
    );
    expect(field).toHaveValue(`${agent.description} typed`);
  });
});
