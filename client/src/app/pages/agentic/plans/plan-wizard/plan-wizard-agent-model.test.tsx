import userEvent from "@testing-library/user-event";

import { Agent, ModelProjection } from "@app/agentic";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { render, screen, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { PlanWizard } from "./plan-wizard";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

// As the controller ships its Agents: no gateway, so no model.
const modelless = {
  id: "1",
  name: "migration-plan-agent",
  model: { id: "", name: "" },
  skills: [{ id: "9", name: "Plan skill" }],
} as unknown as Agent;
const withUnverifiedModel = {
  id: "2",
  name: "Code Migrator",
  model: { id: "m1", name: "Claude" },
  skills: [],
} as unknown as Agent;

/** The agent options and the stage helper, as the stage step reads them. */
describe("PlanWizard: the model of a stage agent", () => {
  beforeEach(() => {
    stubAgentic(server, {
      agents: [modelless, withUnverifiedModel],
      plans: [],
      models: [
        {
          id: "m1",
          name: "Claude",
          provider: { id: "p", name: "Anthropic" },
          verificationStatus: "pending",
        },
      ] as ModelProjection[],
      planSkillsResolve: {
        stages: [],
        everyStage: [{ skills: [] }],
        skills: [],
      } as never,
    });
  });

  const openAgentSelect = async () => {
    const user = userEvent.setup();
    render(<PlanWizard isOpen plan={null} onClose={jest.fn()} />);
    await user.type(screen.getByRole("textbox", { name: /Name/ }), "New plan");
    const next = screen.getByRole("button", { name: "Next" });
    await waitFor(() => expect(next).toBeEnabled());
    await user.click(next);
    await user.click(screen.getByRole("button", { name: /Agent/ }));
    return user;
  };

  it("reads None for an agent with no model, and says it has no model once picked", async () => {
    const user = await openAgentSelect();
    const option = await screen.findByRole("option", {
      name: /migration-plan-agent/,
    });
    expect(option).toHaveTextContent("Model: None · 1 skill");
    await user.click(option);
    expect(
      screen.getByText(
        "migration-plan-agent has no model. A plan run cannot start until it has one."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/which is not verified/)).toBeNull();
  });

  it("still warns about a model that is not verified", async () => {
    const user = await openAgentSelect();
    const option = await screen.findByRole("option", {
      name: /Code Migrator/,
    });
    expect(option).toHaveTextContent("Model: Claude");
    await user.click(option);
    expect(
      screen.getByText(
        "Code Migrator uses Claude, which is not verified. Agents can use a model only after it is verified."
      )
    ).toBeInTheDocument();
  });
});
