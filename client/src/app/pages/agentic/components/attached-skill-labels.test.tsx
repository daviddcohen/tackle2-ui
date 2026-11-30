import * as React from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import type { AttachedSkill } from "@app/agentic";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { withCapabilities } from "@app/test-config/capabilities";
import { createLocationProbe } from "@app/test-config/location-probe";
import { render, screen, within } from "@app/test-config/test-utils";

import {
  AttachedSkillLabels,
  AttachedSkillLabelsProps,
  ManageSkillsButton,
} from "./attached-skill-labels";
import {
  ManageSkillsTarget,
  manageSkillsButtonId,
} from "./manage-skills-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
// The real useLocation, for the location probe.
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));

const trail = [{ title: "Archetypes", path: "/archetypes" }];
const linkTo = (pathname: string): LinkTarget => ({
  to: pathname,
  state: { breadcrumbs: trail },
});

const attached: AttachedSkill[] = [
  { skill: { id: "5", name: "Quarkus best practices" } },
  {
    skill: { id: "3", name: "Corporate coding standards" },
    loadPolicy: "rule",
  },
  { skill: { id: "4", name: "Jakarta EE namespace migration" } },
];

const probe = createLocationProbe();

const renderLabels = (props: Partial<AttachedSkillLabelsProps> = {}) =>
  render(
    <MemoryRouter>
      <AttachedSkillLabels
        attached={attached}
        aria-label="Skills of Java EE Application"
        linkTo={linkTo}
        {...props}
      />
      <probe.LocationProbe />
    </MemoryRouter>
  );

describe("AttachedSkillLabels", () => {
  it("shows a skeleton while the skills load", () => {
    renderLabels({ attached: [], isLoading: true });
    expect(screen.getByText("Loading skills")).toBeInTheDocument();
    expect(screen.queryByText("None")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says Unavailable when the skills query failed, not None", () => {
    renderLabels({ attached: [], isError: true });
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("None")).toBeNull();
  });

  it("says Unavailable when the server keeps no attached skills, even with skills given", () => {
    withCapabilities({ hubScopeSkills: false });
    renderLabels();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText("Quarkus best practices")).toBeNull();
  });

  it("says None when no skill is attached", () => {
    renderLabels({ attached: [] });
    expect(screen.getByText("None")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("lists the skills sorted by name in a named group", () => {
    renderLabels();
    const group = screen.getByRole("list", {
      name: "Skills of Java EE Application",
    });
    expect(
      within(group)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual([
      "Corporate coding standards (Always followed)",
      "Jakarta EE namespace migration",
      "Quarkus best practices",
    ]);
  });

  it("names a rule as always followed", () => {
    renderLabels();
    expect(
      screen.getByRole("link", {
        name: "Corporate coding standards (Always followed)",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Quarkus best practices" })
    ).toBeInTheDocument();
  });

  it("links each skill to its detail page with the trail from linkTo", async () => {
    renderLabels();
    const link = screen.getByRole("link", {
      name: "Jakarta EE namespace migration",
    });
    expect(link).toHaveAttribute("href", "/skills/4");

    await userEvent.click(link);
    expect(probe.location().pathname).toBe("/skills/4");
    expect(probe.location().state).toEqual({ breadcrumbs: trail });
  });
});

describe("ManageSkillsButton", () => {
  const target: ManageSkillsTarget = {
    scope: "targetProfile",
    id: 11,
    name: "Quarkus 3.x",
    archetype: { id: 1, name: "Java EE Application" },
  };

  it("carries the target's id and name and calls onClick", async () => {
    const onClick = jest.fn();
    render(<ManageSkillsButton target={target} onClick={onClick} />);

    const button = screen.getByRole("button", {
      name: "Manage skills for Quarkus 3.x",
    });
    expect(button).toHaveAttribute("id", manageSkillsButtonId(target));
    expect(button).toHaveAttribute("id", "manage-skills-targetProfile-11");
    expect(button).toHaveTextContent("Manage skills");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
