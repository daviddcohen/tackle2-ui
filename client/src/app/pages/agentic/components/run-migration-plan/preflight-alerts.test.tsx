import { render, screen } from "@app/test-config/test-utils";

import { PlanBlockersAlert } from "./preflight-alerts";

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
