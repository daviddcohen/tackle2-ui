import { MigrationPlan, getPlanConfigurationChecks } from "@app/agentic";
import { render, screen } from "@app/test-config/test-utils";

import { PlanConfigurationAlert } from "./plan-configuration-alert";

const plan: MigrationPlan = {
  id: "1",
  name: "Spring Boot upgrade",
  description: "",
  stages: [
    {
      id: "upgrade",
      name: "upgrade",
      agent: { id: "migrator", name: "Migrator" },
      instructions: "",
      requiresApproval: false,
      order: 1,
    },
  ],
};

const renderAlert = (runBlocker: MigrationPlan["runBlocker"]) => {
  const withBlocker = { ...plan, runBlocker };
  render(
    <PlanConfigurationAlert
      plan={withBlocker}
      checks={getPlanConfigurationChecks(withBlocker, undefined, undefined)}
      agents={[]}
      models={[]}
      canViewModels={false}
    />
  );
};

describe("PlanConfigurationAlert: a stage agent that fails every run", () => {
  it("names the agent with several models, as the only issue", () => {
    renderAlert({
      kind: "severalModels",
      agent: { id: "migrator", name: "Migrator" },
      models: ["claude", "gpt"],
    });
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /agentic\.plan\.configurationCheck\.stageAgentRuns\.title/,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "agentic.plan.configurationCheck.stageAgentRuns.severalModels"
      )
    ).toBeInTheDocument();
  });

  it("names the required parameter without a default", () => {
    renderAlert({
      kind: "missingParameter",
      agent: { id: "migrator", name: "Migrator" },
      parameter: "target_version",
    });
    expect(
      screen.getByText(
        "agentic.plan.configurationCheck.stageAgentRuns.missingParameter"
      )
    ).toBeInTheDocument();
  });
});
