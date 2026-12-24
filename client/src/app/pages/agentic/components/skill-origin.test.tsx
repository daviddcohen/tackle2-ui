import * as React from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { SkillOrigin } from "@app/agentic";
import { render, screen, within } from "@app/test-config/test-utils";

import { SkillOriginList } from "./skill-origin";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const agent = { id: "7", name: "Java Code Migrator" };
const archetype = { id: 1, name: "Java EE Application" };
const profile = (id: number, name: string): SkillOrigin => ({
  kind: "targetProfile",
  targetProfile: { id, name },
  archetype,
});

const renderOrigins = (origins: SkillOrigin[]) =>
  render(
    <MemoryRouter>
      <SkillOriginList origins={origins} hasLinks />
    </MemoryRouter>
  );

const lines = (scope: HTMLElement) =>
  within(scope)
    .getAllByRole("listitem")
    .map((item) => [
      item.textContent,
      within(item).queryByRole("link")?.getAttribute("href"),
    ]);

describe("SkillOriginList", () => {
  it("names each origin and links it to where its skills are edited", () => {
    const { container } = renderOrigins([
      { kind: "agent", agent },
      { kind: "collection", agent, collection: { id: "c1", name: "Java" } },
      { kind: "archetype", archetype },
      profile(11, "Quarkus 3.x"),
      { kind: "application", application: { id: 3, name: "Claims" } },
    ]);
    expect(lines(container)).toEqual([
      ["Agent: Java Code Migrator", "/agents/7"],
      ["Collection: Java", "/skills/collections/c1"],
      ["Archetype: Java EE Application", "/archetypes?ar%3AactiveItem=1"],
      [
        "Target profile: Quarkus 3.x (Java EE Application)",
        "/archetypes/1/target-profiles#target-profile-11",
      ],
      ["Application: Claims", "/applications/3?tab=skills"],
    ]);
  });

  it("counts several target profiles, and lists them on demand", async () => {
    renderOrigins([profile(11, "Quarkus 3.x"), profile(32, "Java 8")]);
    await userEvent.click(
      screen.getByRole("button", { name: "2 target profiles" })
    );
    expect(lines(await screen.findByRole("dialog"))).toEqual([
      [
        "Quarkus 3.x (Java EE Application)",
        "/archetypes/1/target-profiles#target-profile-11",
      ],
      [
        "Java 8 (Java EE Application)",
        "/archetypes/1/target-profiles#target-profile-32",
      ],
    ]);
  });
});
