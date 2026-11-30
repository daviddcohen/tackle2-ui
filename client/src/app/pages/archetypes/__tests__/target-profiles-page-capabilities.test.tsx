import { agenticWorkflowsReadScopes } from "@app/scopes";
import { agenticError } from "@app/test-config/agentic-stubs";
import { withCapabilities } from "@app/test-config/capabilities";
import { screen, within } from "@app/test-config/test-utils";

import {
  archetype,
  mockGrantedScopes,
  mockUseHasSomeScopes,
  openKebab,
  openRowAction,
  plans,
  renderPage,
  resetMockState,
  row,
  serve,
  skills,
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

/** The names of the table's column headers. */
const columnHeaders = () =>
  screen.getAllByRole("columnheader").map((header) => header.textContent);

describe("TargetProfilesPage on a server without target profile plans", () => {
  it("has no Migration plan column and no plan action where plans do not record their target profiles", async () => {
    withCapabilities({ targetProfilePlans: false });
    const planRequests: string[] = [];
    serve({
      planList: () => {
        planRequests.push("plans");
        return plans;
      },
    });
    renderPage();

    const profileRow = await row("Quarkus 3.x");
    // A column that would read Unavailable in every row is left out.
    expect(columnHeaders()).toEqual([
      "Name",
      "Generators",
      "Analysis profile",
      "Skills",
      "Row actions",
    ]);
    expect(within(profileRow).queryByText("Unavailable")).toBeNull();
    expect(
      within(profileRow).getByRole("link", {
        name: "Quarkus best practices (Always followed)",
      })
    ).toBeInTheDocument();
    await openKebab("Quarkus 3.x");
    await screen.findByRole("menuitem", { name: "Rename" });
    expect(
      screen.queryByRole("menuitem", { name: /migration plan/ })
    ).toBeNull();
    expect(planRequests).toEqual([]);
  });

  it("leaves the plan out of the delete confirm of a profile that has one", async () => {
    withCapabilities({ targetProfilePlans: false });
    const planRequests: string[] = [];
    serve({
      planList: () => {
        planRequests.push("plans");
        return plans;
      },
    });
    renderPage();

    const dialog = await openRowAction("Quarkus 3.x", "Delete");
    expect(
      within(dialog).getByText(
        "Quarkus 3.x will be deleted. The 2 skills attached to it are not deleted, but agents no longer get them from this target profile. This action cannot be undone."
      )
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/Java EE to Quarkus/)).toBeNull();
    expect(planRequests).toEqual([]);
  });
});

describe("TargetProfilesPage on a server without skills on target profiles", () => {
  it("has no Skills column, offers no Manage skills and requests none", async () => {
    withCapabilities({ hubScopeSkills: false });
    const skillRequests: string[] = [];
    serve({
      skillList: () => {
        skillRequests.push("skills");
        return skills;
      },
    });
    renderPage();

    const quarkus = await row("Quarkus 3.x");
    // The plan still shows; the Skills column is left out.
    expect(columnHeaders()).toEqual([
      "Name",
      "Generators",
      "Analysis profile",
      "Migration plan",
      "Row actions",
    ]);
    expect(
      within(quarkus).getByRole("link", { name: "Java EE to Quarkus" })
    ).toBeInTheDocument();
    expect(within(quarkus).queryByText("Unavailable")).toBeNull();
    expect(
      within(quarkus).queryByRole("link", { name: /Quarkus best practices/ })
    ).toBeNull();
    const liftAndShift = await row("OpenShift lift and shift");
    expect(within(liftAndShift).queryByText("Unavailable")).toBeNull();
    expect(
      within(liftAndShift).queryByRole("link", {
        name: "Containerization standards",
      })
    ).toBeNull();

    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Change migration plan",
      "Delete",
    ]);
    expect(skillRequests).toEqual([]);
  });

  it("leaves the skills out of the delete confirm", async () => {
    withCapabilities({ hubScopeSkills: false });
    const skillRequests: string[] = [];
    serve({
      skillList: () => {
        skillRequests.push("skills");
        return skills;
      },
    });
    renderPage();

    // A profile with a plan and two skills: only the plan sentence.
    const dialog = await openRowAction("Quarkus 3.x", "Delete");
    expect(
      within(dialog).getByText(
        "Quarkus 3.x will be deleted, and applications in Java EE Application can no longer run Java EE to Quarkus on it. This action cannot be undone."
      )
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/skill/)).toBeNull();
    // Delete is not blocked on the skills it does not check.
    expect(
      within(dialog).getByRole("button", { name: "Delete" })
    ).toBeEnabled();
    expect(skillRequests).toEqual([]);
  });

  it("leaves the skills out of the delete confirm of a profile without a plan", async () => {
    withCapabilities({ hubScopeSkills: false });
    serve();
    renderPage();

    // One skill is attached to it on the server.
    const dialog = await openRowAction("OpenShift lift and shift", "Delete");
    expect(
      within(dialog).getByText(
        "OpenShift lift and shift will be deleted. This action cannot be undone."
      )
    ).toBeInTheDocument();
  });
});

describe("TargetProfilesPage on a server with neither plans nor skills on target profiles", () => {
  it("shows only the Hub's columns", async () => {
    withCapabilities({ targetProfilePlans: false, hubScopeSkills: false });
    serve();
    renderPage();

    const quarkus = await row("Quarkus 3.x");
    expect(columnHeaders()).toEqual([
      "Name",
      "Generators",
      "Analysis profile",
      "Row actions",
    ]);
    expect(within(quarkus).getAllByRole("cell")).toHaveLength(4);
    expect(within(quarkus).queryByText("Unavailable")).toBeNull();
    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Delete",
    ]);
  });
});

describe("TargetProfilesPage for a user who may not read migration plans", () => {
  it("has no Migration plan column, requests no plans and keeps Delete on", async () => {
    mockGrantedScopes.denied = [agenticWorkflowsReadScopes];
    const planRequests: string[] = [];
    serve({
      // What the Hub answers a user without the scope.
      planList: () => {
        planRequests.push("plans");
        return agenticError(403);
      },
    });
    renderPage();

    const profileRow = await row("Quarkus 3.x");
    // A column the user cannot read in any row is left out.
    expect(columnHeaders()).toEqual([
      "Name",
      "Generators",
      "Analysis profile",
      "Skills",
      "Row actions",
    ]);
    expect(within(profileRow).queryByText("Unavailable")).toBeNull();
    expect(
      within(profileRow).queryByRole("link", { name: "Java EE to Quarkus" })
    ).toBeNull();
    const items = await openKebab("Quarkus 3.x");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rename",
      "Manage generators",
      "Change analysis profile",
      "Manage skills",
      "Delete",
    ]);
    // No query was allowed, so none failed: no warning, Delete not blocked.
    expect(items[4]).not.toHaveAttribute("aria-disabled", "true");
    expect(
      screen.queryByText("Migration plans and skills could not be loaded")
    ).toBeNull();
    expect(planRequests).toEqual([]);
  });

  it("says nothing about plans, in the description or the delete confirm", async () => {
    mockGrantedScopes.denied = [agenticWorkflowsReadScopes];
    serve();
    renderPage();

    await row("Quarkus 3.x");
    expect(screen.queryByText(/migration plan/i)).toBeNull();

    // Delete stays on, as for any archetype writer; the plan the user
    // cannot read is not named.
    const confirm = await openRowAction("Quarkus 3.x", "Delete");
    expect(
      within(confirm).getByText(
        "Quarkus 3.x will be deleted. The 2 skills attached to it are not deleted, but agents no longer get them from this target profile. This action cannot be undone."
      )
    ).toBeInTheDocument();
    expect(within(confirm).queryByText(/Java EE to Quarkus/)).toBeNull();
  });

  it("leaves the plan step out of the empty state", async () => {
    mockGrantedScopes.denied = [agenticWorkflowsReadScopes];
    serve({
      archetypeResolver: (_req, res, ctx) =>
        res(ctx.json({ ...archetype, profiles: [] })),
    });
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "No target profiles yet" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/migration plan/i)).toBeNull();
  });
});
