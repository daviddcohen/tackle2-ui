import userEvent from "@testing-library/user-event";

import {
  agenticSkillsWriteScopes,
  agenticWorkflowsReadScopes,
  agenticWorkflowsWriteScopes,
  archetypesWriteScopes,
} from "@app/scopes";
import { agenticError } from "@app/test-config/agentic-stubs";
import { screen, within } from "@app/test-config/test-utils";

import {
  mockGrantedScopes,
  mockUseHasSomeScopes,
  openKebab,
  openRowAction,
  renderPage,
  resetMockState,
  row,
  serve,
} from "./target-profiles-page.helpers";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  isAgenticEnabled: true,
}));
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: (scopes: string[]) => mockUseHasSomeScopes(scopes),
}));

beforeEach(resetMockState);

describe("TargetProfilesPage: row actions", () => {
  it("orders the row actions and keeps Delete on for a profile with a plan", async () => {
    serve();
    renderPage();

    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Change migration plan",
      "Manage skills",
      "Delete",
    ]);
    expect(screen.getByRole("separator")).toBeInTheDocument();
    // The plan reference lives on the profile and goes with it.
    expect(items[5]).not.toHaveAttribute("aria-disabled", "true");
  });

  it("offers Assign analysis profile for a profile without one, which reads Not assigned", async () => {
    serve();
    renderPage();

    const liftAndShift = await row("OpenShift lift and shift");
    expect(
      within(liftAndShift).getByRole("cell", { name: "None" })
    ).toBeInTheDocument();
    expect(
      within(liftAndShift).getAllByRole("cell", { name: "Not assigned" })
    ).toHaveLength(2);
    const items = await openKebab("OpenShift lift and shift");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rename",
      "Manage generators",
      "Assign analysis profile",
      "Assign migration plan",
      "Manage skills",
      "Delete",
    ]);
  });

  it("offers Assign migration plan and Delete for a profile without a plan", async () => {
    serve();
    renderPage();

    await openKebab("OpenShift lift and shift");
    expect(
      await screen.findByRole("menuitem", { name: "Assign migration plan" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Delete" })
    ).not.toHaveAttribute("aria-disabled", "true");
  });

  it("opens Manage skills for the profile, named with its archetype", async () => {
    serve();
    renderPage();

    const dialog = await openRowAction("Quarkus 3.x", "Manage skills");
    expect(dialog).toHaveAccessibleName(
      "Manage skills for Quarkus 3.x (Java EE Application)"
    );
    expect(
      await within(dialog).findByRole("button", {
        name: "Remove Quarkus best practices",
      })
    ).toBeInTheDocument();
  });

  it("keeps Manage skills enabled when skills cannot be loaded: the modal says why", async () => {
    serve({ skillList: agenticError(403) });
    renderPage();

    const dialog = await openRowAction("Quarkus 3.x", "Manage skills");
    expect(
      await within(dialog).findByText(
        "Skills could not be loaded. Try again later."
      )
    ).toBeInTheDocument();
  });

  it("disables the plan action and Delete when plans fail", async () => {
    serve({ planList: agenticError(403) });
    renderPage();

    await openKebab("OpenShift lift and shift");
    const assign = await screen.findByRole("menuitem", {
      name: "Assign migration plan",
    });
    expect(assign).toHaveAttribute("aria-disabled", "true");
    // The reason is the item's description and its tooltip on hover.
    expect(assign).toHaveAccessibleDescription(
      "Migration plans are not loaded yet."
    );
    await userEvent.hover(assign);
    expect(
      await screen.findByText("Migration plans are not loaded yet.", {
        selector: '[role="tooltip"] *',
      })
    ).toBeInTheDocument();

    const remove = screen.getByRole("menuitem", { name: "Delete" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    // The reason is the item's description and its tooltip on hover.
    expect(remove).toHaveAccessibleDescription(
      "Usage could not be checked. Try again later."
    );
    await userEvent.hover(remove);
    expect(
      await screen.findByText("Usage could not be checked. Try again later.", {
        selector: '[role="tooltip"] *',
      })
    ).toBeInTheDocument();
  });

  it("disables Delete when skills fail, even without a plan", async () => {
    serve({ skillList: agenticError(403) });
    renderPage();

    await openKebab("OpenShift lift and shift");
    expect(
      await screen.findByRole("menuitem", { name: "Assign migration plan" })
    ).not.toHaveAttribute("aria-disabled", "true");
    const remove = screen.getByRole("menuitem", { name: "Delete" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    // The reason is the item's description and its tooltip on hover.
    expect(remove).toHaveAccessibleDescription(
      "Usage could not be checked. Try again later."
    );
    await userEvent.hover(remove);
    expect(
      await screen.findByText("Usage could not be checked. Try again later.", {
        selector: '[role="tooltip"] *',
      })
    ).toBeInTheDocument();
  });
});

describe("TargetProfilesPage: row actions by scope", () => {
  it("keeps the row actions for a user who can only manage skills", async () => {
    mockGrantedScopes.denied = [
      archetypesWriteScopes,
      agenticWorkflowsWriteScopes,
    ];
    serve();
    renderPage();

    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual(["Manage skills"]);
  });

  it("offers no Manage skills without the skill write scope", async () => {
    mockGrantedScopes.denied = [agenticSkillsWriteScopes];
    serve();
    renderPage();

    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Change migration plan",
      "Delete",
    ]);
  });

  it("offers the plan action with archetype write but no plans write", async () => {
    // Assigning writes the target profile, so plan write is not needed.
    mockGrantedScopes.denied = [agenticWorkflowsWriteScopes];
    serve();
    renderPage();

    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Change migration plan",
      "Manage skills",
      "Delete",
    ]);
    expect(
      screen.getByRole("button", { name: "Create target profile" })
    ).toBeInTheDocument();
  });

  it("offers no plan action without the plans read scope", async () => {
    mockGrantedScopes.denied = [agenticWorkflowsReadScopes];
    serve();
    renderPage();

    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Manage skills",
      "Delete",
    ]);
  });

  it("offers only Manage skills without the archetype write scope, even with plans write", async () => {
    mockGrantedScopes.denied = [archetypesWriteScopes];
    serve();
    renderPage();

    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual(["Manage skills"]);
    expect(screen.queryByRole("separator")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Create target profile" })
    ).toBeNull();
  });

  it("has no toolbar and no row actions for read-only users", async () => {
    mockGrantedScopes.all = false;
    serve();
    renderPage();

    await row("Quarkus 3.x");
    expect(
      screen.queryByRole("button", { name: "Create target profile" })
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Kebab toggle" })).toBeNull();
  });
});
