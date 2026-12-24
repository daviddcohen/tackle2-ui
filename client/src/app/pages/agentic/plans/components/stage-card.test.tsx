import * as React from "react";
import { useForm } from "react-hook-form";
import { MemoryRouter } from "react-router";

import { Agent } from "@app/agentic";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen } from "@app/test-config/test-utils";

import { PlanFormValues } from "../plan-wizard/plan-form";

import { StageCard } from "./stage-card";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const Harness: React.FC<{ agents?: Agent[] }> = ({ agents }) => {
  const { control } = useForm<PlanFormValues>({
    defaultValues: {
      name: "Spring Boot upgrade",
      description: "",
      excludedSkillIds: [],
      stages: [
        {
          id: "upgrade",
          name: "upgrade",
          agentId: null,
          instructions: "",
          requiresApproval: true,
        },
      ],
    },
  });
  return (
    <StageCard
      control={control}
      index={0}
      formKey="upgrade"
      agents={agents}
      isLoadingAgents={false}
      models={[]}
      isExpanded
      onExpand={jest.fn()}
      onRemove={jest.fn()}
      onMoveUp={jest.fn()}
      onMoveDown={jest.fn()}
      canRemove={false}
      canMoveUp={false}
      canMoveDown={false}
      menuAppendTo={() => document.body}
    />
  );
};

describe("StageCard approval without durable approvals", () => {
  it("says where each action is approved, and that one nobody approves is denied", () => {
    withCapabilities({ stageApproval: false });
    render(<Harness />);
    expect(
      screen.getByRole("checkbox", {
        name: "Require approval for each action",
      })
    ).toBeChecked();
    expect(
      screen.getByText(
        "Approve each action on the page of the workflow run while it runs. An action nobody approves is denied."
      )
    ).toBeInTheDocument();
  });
});

describe("StageCard without agents", () => {
  it("links to Agents when the loaded list is empty", () => {
    const { rerender } = render(
      <MemoryRouter>
        <Harness agents={[]} />
      </MemoryRouter>
    );
    expect(screen.getByText("No agents yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to agents" })).toHaveAttribute(
      "href",
      "/agents"
    );
    const toggle = screen.getByRole("button", { name: /^Agent/ });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAccessibleDescription("No agents yet. Go to agents");

    // The list is undefined until it is loaded.
    rerender(
      <MemoryRouter>
        <Harness />
      </MemoryRouter>
    );
    expect(screen.queryByText("No agents yet.")).toBeNull();
  });
});
