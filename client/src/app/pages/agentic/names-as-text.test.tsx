import * as React from "react";
import { render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { MemoryRouter } from "react-router";

import { SkillOriginList } from "@app/pages/agentic/components/skill-origin";
import { TargetProfileLink } from "@app/pages/agentic/plans/components/target-profiles";
import { SkillPlansTable } from "@app/pages/agentic/skills/skill-detail/skill-plans-table";

import en from "../../../../public/locales/en/translation.json";

// The real react-i18next (the Jest config maps the name to a key mock): its
// <Trans> parses the translated string as markup.
jest.mock("react-i18next", () => jest.requireActual("react-i18next-actual"));

beforeAll(() =>
  createInstance()
    .use(
      jest.requireActual<typeof import("react-i18next")>("react-i18next-actual")
        .initReactI18next
    )
    .init({
      lng: "en",
      resources: { en: { translation: en } },
      initAsync: false,
      // As the app sets it (i18n.ts).
      interpolation: { escapeValue: false },
    })
);

/** The tags the English strings hold a name in or beside. */
const TAGS = ["nameLink", "profileLink", "agentLink", "profile", "archetype"];

/**
 * Names a user can save, one of each kind. A line reads only its own tag as
 * markup, so the names that try to pass for a tag hold every tag.
 */
const NAMES = [
  ["characters of markup", "R&D <core>"],
  [
    "an entity and placeholders",
    "Fish &amp; Chips {{name}} {{profile}} {{archetype}} {{agent}}",
  ],
  [
    "tags that close a link and open another",
    TAGS.map((tag) => `</${tag}><${tag} to="https://example.com">Payroll`).join(
      ""
    ),
  ],
  [
    "whole tags with an attribute",
    TAGS.map((tag) => `<${tag} style="color:red">Payroll</${tag}>`).join(""),
  ],
];

interface Surface {
  ui: (name: string) => React.ReactElement;
  /** The line that names it. */
  text: (name: string) => string;
  /** Every link shown: its text and its address. */
  links: (name: string) => [text: string, href: string][];
}

const origins = (name: string, hasLinks: boolean) => (
  <SkillOriginList
    hasLinks={hasLinks}
    origins={[
      { kind: "agent", agent: { id: "7", name } },
      {
        kind: "collection",
        agent: { id: "7", name: "Migrator" },
        collection: { id: "c1", name },
      },
      { kind: "archetype", archetype: { id: 1, name } },
      { kind: "application", application: { id: 3, name } },
    ]}
  />
);

const SURFACES: Record<string, Surface> = {
  "a target profile's name": {
    ui: (name) => (
      <TargetProfileLink
        archetype={{ id: 1, name: "Java EE" }}
        targetProfile={{ id: 11, name }}
      />
    ),
    text: (name) => `${name} (Java EE)`,
    links: (name) => [
      [name, "/archetypes/1/target-profiles#target-profile-11"],
    ],
  },
  "a target profile's archetype": {
    ui: (name) => (
      <TargetProfileLink
        archetype={{ id: 1, name }}
        targetProfile={{ id: 11, name: "Quarkus" }}
      />
    ),
    text: (name) => `Quarkus (${name})`,
    links: () => [
      ["Quarkus", "/archetypes/1/target-profiles#target-profile-11"],
    ],
  },
  "linked skill origins": {
    ui: (name) => origins(name, true),
    text: (name) =>
      `Agent: ${name}Collection: ${name}Archetype: ${name}Application: ${name}`,
    links: (name) => [
      [name, "/agents/7"],
      [name, "/skills/collections/c1"],
      [name, "/archetypes?ar%3AactiveItem=1"],
      [name, "/applications/3?tab=skills"],
    ],
  },
  "plain skill origins": {
    ui: (name) => origins(name, false),
    text: (name) =>
      `Agent: ${name}Collection: ${name}Archetype: ${name}Application: ${name}`,
    links: () => [],
  },
  "one linked target profile origin": {
    ui: (name) => (
      <SkillOriginList
        hasLinks
        origins={[
          {
            kind: "targetProfile",
            targetProfile: { id: 11, name },
            archetype: { id: 1, name },
          },
        ]}
      />
    ),
    text: (name) => `Target profile: ${name} (${name})`,
    links: (name) => [
      [name, "/archetypes/1/target-profiles#target-profile-11"],
    ],
  },
  "one plain target profile origin": {
    ui: (name) => (
      <SkillOriginList
        origins={[
          {
            kind: "targetProfile",
            targetProfile: { id: 11, name },
            archetype: { id: 1, name },
          },
        ]}
      />
    ),
    text: (name) => `Target profile: ${name} (${name})`,
    links: () => [],
  },
  "the agent that runs a stage": {
    ui: (name) => (
      <SkillPlansTable
        aria-label="Plans"
        plans={[
          {
            plan: { id: "p1", name: "Plan" },
            placements: [
              {
                stage: { order: 1, name: "Migrate" },
                from: [{ kind: "agent", agent: { id: "7", name } }],
                excluded: false,
              },
            ],
          },
        ]}
      />
    ),
    text: (name) => `Run by ${name}`,
    links: (name) => [
      ["Plan", "/migration-plans/p1"],
      [name, "/agents/7"],
      [name, "/agents/7"],
    ],
  },
};

describe.each(Object.entries(SURFACES))("%s", (_, surface) => {
  it.each(NAMES)("stays text and leaves the links alone: %s", (_, name) => {
    const { container } = render(
      <MemoryRouter>{surface.ui(name)}</MemoryRouter>
    );
    expect(container.textContent).toContain(surface.text(name));
    expect(
      screen
        .queryAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual(surface.links(name));
  });
});

it("keeps a link and its focus when its line renders again", () => {
  const line = () => (
    <MemoryRouter>
      <TargetProfileLink
        archetype={{ id: 1, name: "Java EE" }}
        targetProfile={{ id: 11, name: "Quarkus" }}
      />
    </MemoryRouter>
  );
  const { rerender } = render(line());
  const link = screen.getByRole("link", { name: "Quarkus" });
  link.focus();
  rerender(line());
  expect(screen.getByRole("link", { name: "Quarkus" })).toBe(link);
  expect(link).toHaveFocus();
});
