import * as React from "react";
import { MemoryRouter } from "react-router";

import type { AttachedSkill } from "@app/agentic";
import { render, screen } from "@app/test-config/test-utils";

import {
  AttachedSkillLabels,
  AttachedSkillLabelsProps,
} from "./attached-skill-labels";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const attached: AttachedSkill[] = [
  { skill: { id: "5", name: "Quarkus best practices" } },
  {
    skill: { id: "3", name: "Corporate coding standards" },
    loadPolicy: "rule",
  },
];

const renderLabels = (props: Partial<AttachedSkillLabelsProps>) =>
  render(
    <MemoryRouter>
      <AttachedSkillLabels attached={[]} aria-label="Skills" {...props} />
    </MemoryRouter>
  );

describe("AttachedSkillLabels", () => {
  it("links the skills by name, and marks a rule", () => {
    renderLabels({ attached });
    expect(
      screen
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([
      ["Corporate coding standards (Always followed)", "/skills/3"],
      ["Quarkus best practices", "/skills/5"],
    ]);
  });

  it.each([
    ["None", {}],
    ["Loading skills", { isLoading: true }],
    ["Unavailable", { isError: true }],
  ])("says %s without skills", (text, props) => {
    renderLabels(props);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
