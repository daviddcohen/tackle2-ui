jest.unmock("react-router-dom");

import { MemoryRouter } from "react-router-dom";

import {
  Agent,
  ApplicationMigrationMap,
  ApplicationMigrationView,
  MigrationPlan,
} from "@app/agentic";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { render, screen } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { MigrationPreflightModal } from "./preflight-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const view = (
  overrides: Partial<ApplicationMigrationView> = {}
): ApplicationMigrationView => ({
  configured: true,
  intervention: "none",
  stages: [],
  preflight: "ready",
  plan: { id: "1", name: "Java EE to Quarkus" },
  ...overrides,
});

const applications = [
  { id: 1, name: "Customer Management" },
  { id: 2, name: "Inventory Service" },
];
const migrations: ApplicationMigrationMap = { 1: view(), 2: view() };

// One stage on an Agent the stub serves without a Model: the plans list
// reports the plan blocked.
const blockedPlan: MigrationPlan = {
  id: "1",
  name: "Java EE to Quarkus",
  description: "",
  stages: [
    {
      id: "migrate",
      name: "Migrate",
      agent: { id: "a1", name: "Code Migrator" },
      instructions: "",
      requiresApproval: false,
      order: 1,
    },
  ],
};

/** The Run dialog's words, in English, when the plan's stage Agent has no model. */
describe("MigrationPreflightModal: a plan whose stage Agent has no model", () => {
  it("counts no application as ready, and each row says why", async () => {
    stubAgentic(server, { plans: [blockedPlan] });
    render(
      <MemoryRouter>
        <MigrationPreflightModal
          applications={applications}
          migrations={migrations}
          onClose={jest.fn()}
          onStartReady={jest.fn()}
        />
      </MemoryRouter>
    );
    expect(
      await screen.findByText("0 of 2 applications are ready.")
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(
        "Agent Code Migrator has no model, and the run does not set one."
      )
    ).toHaveLength(2);
    expect(screen.queryByText("Ready to start")).toBeNull();
  });
});

/** The Run dialog's words, in English, when the Hub reports the plan not Ready. */
describe("MigrationPreflightModal: a plan the Hub reports not ready", () => {
  const reason = 'stage "migrate": Agent "Code Migrator" is not Ready';
  const notReadyPlan: MigrationPlan = {
    ...blockedPlan,
    readiness: { ready: false, message: reason },
  };
  const modelAgent: Agent = {
    id: "a1",
    name: "Code Migrator",
    description: "",
    model: { id: "claude", name: "Claude" },
    skills: [],
    prompt: "",
    capabilities: [],
    parameters: [],
  };

  it("counts no application as ready, and each row gives the controller's reason", async () => {
    stubAgentic(server, { plans: [notReadyPlan], agents: [modelAgent] });
    render(
      <MemoryRouter>
        <MigrationPreflightModal
          applications={applications}
          migrations={migrations}
          onClose={jest.fn()}
          onStartReady={jest.fn()}
        />
      </MemoryRouter>
    );
    expect(
      await screen.findByText("0 of 2 applications are ready.")
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(`The migration plan is not ready: ${reason}`)
    ).toHaveLength(2);
    expect(screen.queryByText("Ready to start")).toBeNull();
  });
});
