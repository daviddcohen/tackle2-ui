import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router";

import { ApplicationMigrationView, Skill } from "@app/agentic";
import { agenticSkillsWriteScopes } from "@app/scopes";
import {
  AgenticFixtures,
  agenticError,
  stubAgentic,
} from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { render, screen, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { SkillsTab } from "./skills-tab";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));

const mockState = { canManageSkills: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) =>
    mockState.canManageSkills || scopes !== agenticSkillsWriteScopes,
}));

const JAVA_EE = { id: 1, name: "Java EE Application" };
const QUARKUS = { id: 11, name: "Quarkus 3.x" };
const PAYARA = { id: 13, name: "Payara 6" };

const skill = (
  id: string,
  name: string,
  associations: Skill["associations"]
): Skill => ({
  id,
  name,
  description: "",
  sourceType: "inline",
  associations,
  loadPolicy: "skill",
});

const skills: Skill[] = [
  skill("ejb-to-cdi", "EJB to CDI", [
    { scope: "application", resource: { id: 3, name: "Claims Processing" } },
    { scope: "archetype", resource: JAVA_EE },
  ]),
  skill("jakarta-ee", "Jakarta EE", [
    { scope: "targetProfile", resource: QUARKUS },
  ]),
  skill("spring-boot", "Spring Boot", [
    { scope: "application", resource: { id: 4, name: "Another" } },
    { scope: "targetProfile", resource: PAYARA },
  ]),
];

const migration: ApplicationMigrationView = {
  configured: true,
  intervention: "none",
  stages: [],
  migrationPaths: [
    {
      archetype: JAVA_EE,
      targetProfile: QUARKUS,
      plan: { id: "java-ee-to-quarkus", name: "Java EE to Quarkus" },
    },
    // Without a plan no run uses it.
    { archetype: JAVA_EE, targetProfile: PAYARA },
  ],
};

const onManageSkills = jest.fn();

const renderTab = (fixtures: AgenticFixtures = {}) => {
  window.history.replaceState(null, "", "/applications/3?tab=skills");
  stubAgentic(server, {
    skills,
    applicationMigrations: { 3: migration },
    ...fixtures,
  });
  render(
    <BrowserRouter>
      <SkillsTab
        applicationId={3}
        applicationName="Claims Processing"
        archetypes={[JAVA_EE]}
        onManageSkills={onManageSkills}
      />
    </BrowserRouter>
  );
};

/** The table's rows, each as its cells' text. */
const rows = async () =>
  within(await screen.findByRole("grid", { name: "Skills" }))
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent)
    );

const EJB = [
  "EJB to CDI",
  "Archetype: Java EE ApplicationApplication: Claims Processing",
  "Available when needed",
];
const JAKARTA = [
  "Jakarta EE",
  "Target profile: Quarkus 3.x (Java EE Application)",
  "Available when needed",
];

beforeEach(() => {
  mockState.canManageSkills = true;
});

describe("SkillsTab", () => {
  it("lists each skill of the application once, with everything it comes from", async () => {
    renderTab();
    await screen.findByText("Jakarta EE");
    expect(await rows()).toEqual([EJB, JAKARTA]);
    expect(screen.getByRole("link", { name: "EJB to CDI" })).toHaveAttribute(
      "href",
      "/skills/ejb-to-cdi"
    );
  });

  it("filters the skills by what they come from", async () => {
    renderTab();
    await screen.findByText("Jakarta EE");
    await userEvent.click(
      screen.getAllByRole("button", { name: "Skill", expanded: false })[0]
    );
    await userEvent.click(screen.getByRole("menuitem", { name: "From" }));
    await userEvent.click(
      screen.getByRole("combobox", { name: "Type to filter" })
    );
    await userEvent.click(
      within(screen.getByRole("menuitem", { name: /Quarkus/ })).getByRole(
        "checkbox"
      )
    );
    expect(await rows()).toEqual([JAKARTA]);
  });

  it("says None without skills", async () => {
    renderTab({ skills: [] });
    expect(await screen.findByText("None")).toBeVisible();
  });

  it("offers Manage skills to a writer", async () => {
    renderTab();
    await userEvent.click(
      await screen.findByRole("button", { name: /Manage skills/ })
    );
    expect(onManageSkills).toHaveBeenCalled();
  });

  it("offers no Manage skills to a reader", async () => {
    mockState.canManageSkills = false;
    renderTab();
    await rows();
    expect(screen.queryByRole("button", { name: /Manage skills/ })).toBeNull();
  });

  it("says when the target profiles' skills cannot be read", async () => {
    renderTab({ applicationMigrations: agenticError(403) });
    expect(await screen.findByText("Unavailable")).toBeVisible();
    expect(await rows()).toEqual([EJB]);
  });

  it("does not say None when the skills cannot be read", async () => {
    renderTab({ skills: agenticError(403) });
    expect(await screen.findByText("Unable to connect")).toBeVisible();
    expect(screen.queryByText("None")).toBeNull();
  });

  it("leaves out the target profiles without `targetProfilePlans`", async () => {
    withCapabilities({ targetProfilePlans: false });
    renderTab();
    expect(await rows()).toEqual([EJB]);
    expect(screen.queryByText(/Target profile/)).toBeNull();
  });
});
