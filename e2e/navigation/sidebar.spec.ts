import {
  type Role,
  type World,
  errorBoundary,
  expect,
  expectNavCurrent,
  gotoWorld,
  mainHeading,
  perspectiveToggle,
  sidebar,
  test,
} from "../support";

// In sidebar order: primary objects first, building blocks after.
const agenticItems = [
  {
    name: "Migration plans",
    href: "/migration-plans",
    heading: "Migration plans",
  },
  { name: "Plan runs", href: "/plan-runs", heading: "Plan runs" },
  { name: "Agents", href: "/agents", heading: "Agents" },
  { name: "Skills", href: "/skills", heading: "Skills" },
];

const migrationItems = [
  {
    name: "Application inventory",
    href: "/applications",
    heading: "Application inventory",
  },
  { name: "Archetypes", href: "/archetypes", heading: "Archetypes" },
  {
    name: "Migration waves",
    href: "/migration-waves",
    heading: "Migration waves",
  },
  { name: "Reports", href: "/reports" },
  { name: "Issues", href: "/issues/all", heading: "Issues" },
  { name: "Insights", href: "/insights/all", heading: "Insights" },
  { name: "Dependencies", href: "/dependencies", heading: "Dependencies" },
  {
    name: "Analysis Profiles",
    href: "/analysis-profiles",
    heading: "Analysis Profiles",
  },
  { name: "Controls", href: "/controls", heading: "Controls" },
  {
    name: "Custom migration targets",
    href: "/migration-targets",
    heading: "Custom migration targets",
  },
  { name: "Task Manager", href: "/tasks", heading: "Task Manager" },
];

const adminItems = [
  { name: "General", href: "/general", heading: "General configuration" },
  { name: "Credentials", href: "/identities", heading: "Credentials" },
  { name: "Model providers", href: "/providers", heading: "Model providers" },
  { name: "Models", href: "/models", heading: "Models" },
  { name: "Git", href: "/repositories/git", heading: "Git configuration" },
  {
    name: "Subversion",
    href: "/repositories/svn",
    heading: "Subversion configuration",
  },
  {
    name: "Maven",
    href: "/repositories/maven",
    heading: "Maven configuration",
  },
  { name: "Proxy", href: "/proxies", heading: "Proxy configuration" },
  { name: "Jira", href: "/jira", heading: "Jira configuration" },
  { name: "Assessment questionnaires", href: "/assessment" },
  {
    name: "Source platforms",
    href: "/source-platforms",
    heading: "Source platforms",
  },
  { name: "Generators", href: "/asset-generators", heading: "Generators" },
  { name: "Task Manager", href: "/tasks", heading: "Task Manager" },
  { name: "Users", href: "/users", heading: "Users" },
  { name: "Tokens", href: "/tokens", heading: "Tokens" },
  { name: "Roles", href: "/roles", heading: "Roles" },
  { name: "Scopes", href: "/scopes", heading: "Scopes" },
];

for (const role of ["admin", "architect", "migrator"] as Role[]) {
  test(`${role}: Migration sidebar exposes every item and the Agentic migration group`, async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { role });
    await expect(mainHeading(page)).toHaveText("Application inventory");
    const nav = sidebar(page);
    const groupName = { name: "Agentic migration" };
    await expect(nav.getByRole("button", groupName)).toBeVisible();
    // Items are listed in sidebar order: primary objects first.
    await expect(
      nav
        .getByRole("listitem")
        .filter({ has: page.getByRole("button", groupName) })
        .getByRole("link")
    ).toHaveText(agenticItems.map((item) => item.name));
    for (const item of [...migrationItems, ...agenticItems]) {
      await expect(
        nav.getByRole("link", { name: item.name, exact: true })
      ).toHaveAttribute("href", item.href);
    }
    // Administration-only items never leak into the Migration perspective.
    for (const name of ["Models", "Model providers", "General"]) {
      await expect(nav.getByRole("link", { name, exact: true })).toHaveCount(0);
    }
  });

  test(`${role}: each agentic sidebar item opens its page and highlights itself`, async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { role, scenario: "failed" });
    await expect(mainHeading(page)).toHaveText("Application inventory");
    for (const item of agenticItems) {
      await sidebar(page)
        .getByRole("link", { name: item.name, exact: true })
        .click();
      await expect(mainHeading(page)).toHaveText(item.heading);
      await expectNavCurrent(page, item.name);
    }
  });
}

test("Administration sidebar lists every upstream item plus Model providers and Models", async ({
  page,
}) => {
  await gotoWorld(page, "/general", { role: "admin" });
  await expect(mainHeading(page)).toHaveText("General configuration");
  for (const item of adminItems) {
    await expect(
      sidebar(page).getByRole("link", { name: item.name, exact: true })
    ).toHaveAttribute("href", item.href);
  }
  await expect(
    sidebar(page).getByRole("link", {
      name: /^(Credentials|Model providers|Models)$/,
    })
  ).toHaveText(["Credentials", "Model providers", "Models"]);
});

test("Administration sidebar items open their pages and highlight", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await gotoWorld(page, "/general", { role: "admin" });
  for (const item of adminItems.filter((entry) => entry.heading)) {
    await sidebar(page)
      .getByRole("link", { name: item.name, exact: true })
      .click();
    await expect(mainHeading(page)).toHaveText(item.heading!);
    await expectNavCurrent(page, item.name);
    await expect(perspectiveToggle(page)).toHaveText("Administration");
  }
});

test("Task Manager opened from Administration keeps the Administration sidebar", async ({
  page,
}) => {
  await gotoWorld(page, "/models", { role: "admin" });
  await sidebar(page)
    .getByRole("link", { name: "Task Manager", exact: true })
    .click();
  await expect(mainHeading(page)).toHaveText("Task Manager");
  await expect(perspectiveToggle(page)).toHaveText("Administration");
  await expect(
    sidebar(page).getByRole("link", { name: "Models", exact: true })
  ).toBeVisible();
});

test("detail pages highlight their owning sidebar item", async ({ page }) => {
  for (const [path, item] of [
    ["/agents/1", "Agents"],
    ["/migration-plans/1", "Migration plans"],
    ["/plan-runs/1/stages/2", "Plan runs"],
    ["/skills/collections/1", "Skills"],
    ["/applications/1", "Application inventory"],
    ["/archetypes/1/target-profiles", "Archetypes"],
  ] as const) {
    await gotoWorld(page, path);
    await expect(mainHeading(page)).toBeVisible();
    await expectNavCurrent(page, item);
  }
});

test.describe("perspective toggle", () => {
  test("admin switches between Administration and Migration", async ({
    page,
  }) => {
    await gotoWorld(page, "/models", { role: "admin" });
    await expect(perspectiveToggle(page)).toHaveText("Administration");
    await perspectiveToggle(page).click();
    await expect(page.getByRole("listbox").getByRole("option")).toHaveText([
      "Migration",
      "Administration",
    ]);
    await page
      .getByRole("listbox")
      .getByRole("option", { name: "Migration" })
      .click();
    await expect(page).toHaveURL(/\/applications(\?|$)/);
    await expect(mainHeading(page)).toHaveText("Application inventory");
    await expect(perspectiveToggle(page)).toHaveText("Migration");

    await perspectiveToggle(page).click();
    await page
      .getByRole("listbox")
      .getByRole("option", { name: "Administration" })
      .click();
    await expect(page).toHaveURL(/\/general(\?|$)/);
    await expect(mainHeading(page)).toHaveText("General configuration");
    await expect(perspectiveToggle(page)).toHaveText("Administration");
  });

  test("architect only gets the Migration perspective", async ({ page }) => {
    await gotoWorld(page, "/applications", { role: "architect" });
    await expect(perspectiveToggle(page)).toHaveText("Migration");
    await perspectiveToggle(page).click();
    await expect(page.getByRole("listbox").getByRole("option")).toHaveText([
      "Migration",
    ]);
  });
});

// Each role's sidebar pages in the worlds that role works in, including slow
// (`loading`) and failing (`apiError`) reads: every page renders its heading,
// no error boundary shows and nothing throws.
const worldsByRole: Record<Role, World[]> = {
  admin: [
    { scenario: "initial" },
    { scenario: "partialConfiguration" },
    { scenario: "configured" },
    { scenario: "failed" },
    { loading: true },
    { apiError: true },
  ],
  architect: [
    { scenario: "initial" },
    { scenario: "partialConfiguration" },
    { scenario: "configured" },
    { scenario: "preflightBlocked" },
    { scenario: "queued" },
    { scenario: "running" },
    { scenario: "actionRequired" },
    { scenario: "failed" },
    { scenario: "completed" },
    { loading: true },
    { apiError: true },
  ],
  migrator: [
    { scenario: "configured" },
    { scenario: "running" },
    { scenario: "actionRequired" },
    { scenario: "failed" },
    { scenario: "completed" },
  ],
};

const worldName = (world: World) =>
  world.loading ? "loading" : world.apiError ? "apiError" : world.scenario;

test.describe("sidebar pages in every role's worlds", () => {
  for (const [role, worlds] of Object.entries(worldsByRole) as [
    Role,
    World[],
  ][]) {
    for (const world of worlds) {
      test(`${role} / ${worldName(world)}: the sidebar pages render`, async ({
        page,
        pageErrors,
      }) => {
        await gotoWorld(page, "/applications", { role, ...world });
        await expect(mainHeading(page)).toHaveText("Application inventory");
        for (const name of [
          "Agents",
          "Plan runs",
          "Skills",
          "Application inventory",
        ]) {
          await sidebar(page).getByRole("link", { name, exact: true }).click();
          await expect(mainHeading(page)).toHaveText(name);
          await expect(errorBoundary(page)).toHaveCount(0);
        }
        expect(pageErrors).toEqual([]);
      });
    }
  }
});
