import {
  type Role,
  breadcrumbTitles,
  errorBoundary,
  expect,
  expectNavCurrent,
  gotoWorld,
  mainHeading,
  searchParam,
  test,
} from "../support";

interface RouteCase {
  path: string;
  role?: Role;
  heading: string | RegExp;
  nav?: string;
  crumbs?: string[];
}

/** Every route in Paths.ts/Routes.tsx with a valid id, as seen by a role that may open it. */
const routes: RouteCase[] = [
  // Agentic routes
  { path: "/agents", heading: "Agents", nav: "Agents" },
  {
    path: "/agents/1",
    heading: "Migration Proposal Agent",
    nav: "Agents",
    crumbs: ["Agents", "Migration Proposal Agent"],
  },
  {
    path: "/migration-plans",
    heading: "Migration plans",
    nav: "Migration plans",
  },
  {
    path: "/migration-plans/1",
    heading: "Java EE to Quarkus",
    nav: "Migration plans",
    crumbs: ["Migration plans", "Java EE to Quarkus"],
  },
  { path: "/plan-runs", heading: "Plan runs", nav: "Plan runs" },
  {
    path: "/plan-runs/1",
    heading: "Run #1: Java EE to Quarkus",
    nav: "Plan runs",
    crumbs: ["Plan runs", "Run #1: Java EE to Quarkus"],
  },
  {
    path: "/plan-runs/1/stages/1",
    heading: "Prepare proposal",
    nav: "Plan runs",
    crumbs: ["Plan runs", "Run #1: Java EE to Quarkus", "Prepare proposal"],
  },
  { path: "/skills", heading: "Skills", nav: "Skills" },
  {
    path: "/skills/1",
    heading: "Spring Boot to Quarkus migration",
    nav: "Skills",
    crumbs: ["Skills", "Spring Boot to Quarkus migration"],
  },
  {
    path: "/skills/collections/1",
    heading: "Java modernization foundation",
    nav: "Skills",
    crumbs: ["Skills", "Java modernization foundation"],
  },
  {
    path: "/applications/1",
    heading: "Customer Management",
    nav: "Application inventory",
    crumbs: ["Application inventory", "Customer Management"],
  },
  {
    path: "/models",
    role: "admin",
    heading: "Models",
    nav: "Models",
  },
  {
    path: "/providers",
    role: "admin",
    heading: "Model providers",
    nav: "Model providers",
  },
  // Upstream Migration routes
  {
    path: "/applications",
    heading: "Application inventory",
    nav: "Application inventory",
  },
  {
    path: "/applications/application-imports",
    heading: "Application imports",
    nav: "Application inventory",
  },
  {
    path: "/applications/1/review",
    heading: "Review",
    nav: "Application inventory",
  },
  { path: "/archetypes", heading: "Archetypes", nav: "Archetypes" },
  {
    path: "/archetypes/1/target-profiles",
    heading: "Target profiles",
    nav: "Archetypes",
    crumbs: ["Archetypes", "Java EE Application", "Target profiles"],
  },
  { path: "/archetypes/1/review", heading: "Review", nav: "Archetypes" },
  { path: "/controls/stakeholders", heading: "Controls", nav: "Controls" },
  {
    path: "/controls/stakeholder-groups",
    heading: "Controls",
    nav: "Controls",
  },
  { path: "/controls/job-functions", heading: "Controls", nav: "Controls" },
  { path: "/controls/tags", heading: "Controls", nav: "Controls" },
  { path: "/controls/business-services", heading: "Controls", nav: "Controls" },
  {
    path: "/migration-waves",
    heading: "Migration waves",
    nav: "Migration waves",
  },
  { path: "/issues/all", heading: "Issues", nav: "Issues" },
  { path: "/issues/single-app", heading: "Issues" },
  { path: "/insights/all", heading: "Insights", nav: "Insights" },
  { path: "/dependencies", heading: "Dependencies", nav: "Dependencies" },
  {
    path: "/migration-targets",
    heading: "Custom migration targets",
    nav: "Custom migration targets",
  },
  {
    path: "/analysis-profiles",
    heading: "Analysis Profiles",
    nav: "Analysis Profiles",
  },
  { path: "/tasks", heading: "Task Manager", nav: "Task Manager" },
  // Upstream Administration routes
  {
    path: "/general",
    role: "admin",
    heading: "General configuration",
    nav: "General",
  },
  {
    path: "/identities",
    role: "admin",
    heading: "Credentials",
    nav: "Credentials",
  },
  {
    path: "/repositories/git",
    role: "admin",
    heading: "Git configuration",
    nav: "Git",
  },
  {
    path: "/repositories/svn",
    role: "admin",
    heading: "Subversion configuration",
    nav: "Subversion",
  },
  {
    path: "/repositories/maven",
    role: "admin",
    heading: "Maven configuration",
    nav: "Maven",
  },
  {
    path: "/proxies",
    role: "admin",
    heading: "Proxy configuration",
    nav: "Proxy",
  },
  {
    path: "/jira",
    role: "admin",
    heading: "Jira configuration",
    nav: "Jira",
  },
  {
    path: "/source-platforms",
    role: "admin",
    heading: "Source platforms",
    nav: "Source platforms",
  },
  {
    path: "/asset-generators",
    role: "admin",
    heading: "Generators",
    nav: "Generators",
  },
  {
    path: "/users",
    role: "admin",
    heading: "Users",
    nav: "Users",
  },
  {
    path: "/roles",
    role: "admin",
    heading: "Roles",
    nav: "Roles",
  },
  {
    path: "/scopes",
    role: "admin",
    heading: "Scopes",
    nav: "Scopes",
  },
];

for (const route of routes) {
  test(`${route.path} renders its page, sidebar item and breadcrumbs`, async ({
    page,
    pageErrors,
  }) => {
    await gotoWorld(page, route.path, { role: route.role });
    await expect(mainHeading(page)).toHaveText(route.heading);
    expect(new URL(page.url()).pathname).toBe(route.path);
    if (route.nav) await expectNavCurrent(page, route.nav);
    if (route.crumbs)
      await expect.poll(() => breadcrumbTitles(page)).toEqual(route.crumbs);
    await expect(errorBoundary(page)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
}

test.describe("pages that crashed under MOCK=stub (fixed: questionnaire mock returns an array)", () => {
  // mocks/stub-new-work/assessments.ts returns the questionnaire record object,
  // not an array, for GET /hub/questionnaires. Same code on upstream/main.
  for (const [path, role] of [
    ["/reports", "architect"],
    ["/applications/assessment-actions/1", "architect"],
    ["/archetypes/assessment-actions/1", "architect"],
    ["/assessment", "admin"],
  ] as const) {
    test(`${path} renders without the error boundary`, async ({
      page,
      pageErrors,
    }) => {
      await gotoWorld(page, path, { role });
      // The crash happens once questionnaires resolve, so wait for the network to settle.
      await page.waitForLoadState("networkidle");
      await expect(errorBoundary(page)).toHaveCount(0);
      await expect(mainHeading(page)).toBeVisible();
      expect(pageErrors).toEqual([]);
    });
  }
});

test.describe("unknown and retired routes", () => {
  for (const path of [
    "/totally-bogus-route",
    "/not-found",
    "/waves",
    "/repositories",
    // Upstream agentic console routes, replaced on purpose by the agentic UI
    "/agent-runs",
    "/workflows",
    "/workflow-runs",
    "/gateways",
  ]) {
    test(`${path} redirects to the inventory without its query`, async ({
      page,
    }) => {
      await gotoWorld(page, path, {
        role: "migrator",
        scenario: "running",
        params: { filters: "x" },
      });
      await expect(mainHeading(page)).toHaveText("Application inventory");
      const url = new URL(page.url());
      expect(url.pathname).toBe("/applications");
      expect(url.search).toBe("");
    });
  }

  test("/skills/collections (Paths.skillCollections) opens the Skill collections tab", async ({
    page,
  }) => {
    await gotoWorld(page, "/skills/collections");
    await expect(mainHeading(page)).toHaveText("Skills", { timeout: 15_000 });
    expect(new URL(page.url()).pathname).toBe("/skills");
    expect(searchParam(page, "tab")).toBe("collections");
    expect(searchParam(page, "skills:filters")).toBeNull();
    await expect(
      page.getByRole("tab", { name: "Skill collections" })
    ).toHaveAttribute("aria-selected", "true");
  });

  for (const path of [
    "/applications/analysis-tab",
    "/applications/assessment-tab",
  ]) {
    test(`${path} (declared in Paths.ts) is not swallowed by the application detail route`, async ({
      page,
    }) => {
      await gotoWorld(page, path);
      await expect(mainHeading(page)).toHaveText("Application inventory", {
        timeout: 15_000,
      });
    });
  }
});

test.describe("administration routes are scope-gated per role", () => {
  for (const role of ["architect", "migrator"] as const) {
    for (const path of ["/models", "/providers", "/general", "/identities"]) {
      test(`${role} opening ${path} lands on the inventory`, async ({
        page,
      }) => {
        await gotoWorld(page, path, { role });
        await expect(mainHeading(page)).toHaveText("Application inventory");
        expect(new URL(page.url()).pathname).toBe("/applications");
      });
    }
  }
});
