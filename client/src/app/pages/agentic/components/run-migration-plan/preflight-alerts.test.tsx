import { englishT } from "@app/test-config/english-i18n";
import { render, screen } from "@app/test-config/test-utils";

import { PlanBlockersAlert, planRunBlockerReason } from "./preflight-alerts";

describe("PlanBlockersAlert", () => {
  it("names each plan that cannot run and why, under a level 2 heading", () => {
    render(
      <PlanBlockersAlert
        blockers={[
          {
            plan: { id: "1", name: "Java EE to Quarkus" },
            blocker: { kind: "noModel", agent: { id: "9", name: "Migrator" } },
          },
          {
            plan: { id: "2", name: "Spring Boot to Quarkus" },
            blocker: { kind: "noModel", agent: { id: "7", name: "Reviewer" } },
          },
        ]}
      />
    );
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /agentic\.execution\.cannotStartTitle/,
      })
    ).toBeInTheDocument();
    // One sentence per plan.
    expect(screen.getAllByText("agentic.execution.planBlocked")).toHaveLength(
      2
    );
  });
});

describe("planRunBlockerReason", () => {
  const t = ((key: string, values?: object) =>
    `${key} ${JSON.stringify(values ?? {})}`) as unknown as Parameters<
    typeof planRunBlockerReason
  >[1];
  const agent = { id: "9", name: "Migrator" };

  it("names the agent and its models when it has several", () => {
    expect(
      planRunBlockerReason(
        { kind: "severalModels", agent, models: ["claude", "gpt"] },
        t
      )
    ).toBe(
      'agentic.execution.preflightReason.severalModels {"agent":"Migrator","models":"claude, gpt"}'
    );
  });

  it("says removing the other models is an edit outside the Hub", () => {
    // The agent form edits only the first model and keeps the others.
    expect(
      planRunBlockerReason(
        { kind: "severalModels", agent, models: ["claude", "gpt"] },
        englishT as unknown as Parameters<typeof planRunBlockerReason>[1]
      )
    ).toBe(
      "Agent Migrator has several models (claude, gpt), and the run does not pick one. The agent form changes only the first model, so removing the others needs an edit of the Agent resource outside the Hub."
    );
  });

  it("names the agent and the required parameter", () => {
    expect(
      planRunBlockerReason(
        { kind: "missingParameter", agent, parameter: "target_version" },
        t
      )
    ).toBe(
      'agentic.execution.preflightReason.missingParameter {"agent":"Migrator","parameter":"target_version"}'
    );
  });
});
