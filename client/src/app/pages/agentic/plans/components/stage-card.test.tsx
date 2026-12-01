import * as React from "react";
import { useForm } from "react-hook-form";

import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen } from "@app/test-config/test-utils";

import { PlanFormValues } from "../plan-wizard/plan-form";

import { StageCard } from "./stage-card";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const Harness: React.FC = () => {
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
      agents={[]}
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
  it("says each action is denied at once with nobody on the stage page", () => {
    withCapabilities({ stageApproval: false });
    render(<Harness />);
    expect(
      screen.getByRole("checkbox", {
        name: "Require approval for each action",
      })
    ).toBeChecked();
    expect(
      screen.getByText(
        /With nobody on that page, each action is denied at once/
      )
    ).toBeInTheDocument();
  });
});
