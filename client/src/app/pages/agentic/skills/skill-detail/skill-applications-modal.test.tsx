import * as React from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { Archetype } from "@app/api/models";
import { render, screen, within } from "@app/test-config/test-utils";

import { SkillApplicationsModal } from "./skill-applications-modal";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));

const applications = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1,
  name: `Service ${index + 1}`,
}));

const archetypes = [
  { id: 1, name: "Java EE Application", applications: [applications[0]] },
  {
    id: 2,
    name: "Spring Boot Application",
    applications: applications.slice(0, 11),
  },
] as Archetype[];

const rows = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent)
    );

describe("SkillApplicationsModal", () => {
  it("lists each application with its archetypes, linked to its skills, paged and searched", async () => {
    render(
      <MemoryRouter>
        <SkillApplicationsModal
          description="Attached to Secure coding checklist."
          applications={applications}
          archetypes={archetypes}
          onClose={jest.fn()}
        />
      </MemoryRouter>
    );
    const user = userEvent.setup();

    const dialog = screen.getByRole("dialog", { name: "Applications" });
    expect(dialog).toHaveAccessibleDescription(
      "Attached to Secure coding checklist."
    );
    expect(rows()).toHaveLength(10);
    expect(rows()[0]).toEqual([
      "Service 1",
      "Java EE Application, Spring Boot Application",
    ]);
    expect(screen.getByRole("link", { name: "Service 1" })).toHaveAttribute(
      "href",
      "/applications/1?tab=skills"
    );

    await user.type(
      within(dialog).getByPlaceholderText("Filter by name"),
      "service 12{Enter}"
    );
    expect(rows()).toEqual([["Service 12", "None"]]);
  });
});
