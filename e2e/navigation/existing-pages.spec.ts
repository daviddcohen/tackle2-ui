/**
 * The pages outside the agentic UI, which it must leave working. The mock
 * serves only some of their data, so most are checked to render.
 */
import {
  errorBoundary,
  expect,
  gotoWorld,
  main,
  mainHeading,
  test,
} from "../support";

test.describe("Application inventory", () => {
  test.beforeEach(async ({ page }) => {
    await gotoWorld(page, "/applications");
    await expect(
      main(page).getByRole("link", { name: "Customer Management", exact: true })
    ).toBeVisible();
  });

  test("Create Application opens the application form", async ({ page }) => {
    await main(page)
      .getByRole("button", { name: "Create Application" })
      .click();
    await expect(
      page
        .getByRole("dialog", { name: "New application" })
        .getByRole("textbox", { name: /Name/ })
    ).toBeVisible();
  });

  test("the toolbar keeps every filter and filters by name", async ({
    page,
  }) => {
    await main(page)
      .getByRole("button", { name: "Name", exact: true })
      .first()
      .click();
    for (const name of [
      "Archetypes",
      "Source platforms",
      "Business service",
      "Credential type",
      "Repository type",
      "Artifact",
      "Tags",
      "Risk",
      "Analysis",
    ])
      await expect(
        page.getByRole("menuitem", { name, exact: true })
      ).toBeVisible();
    await page.keyboard.press("Escape");
    await main(page)
      .getByRole("combobox", { name: "Type to filter" })
      .fill("Customer");
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: "Customer Management" })
      .click();
    await expect(
      main(page).getByRole("link", { name: "Order Service", exact: true })
    ).toHaveCount(0);
  });

  test("Manage Columns hides a column and restores the defaults", async ({
    page,
  }) => {
    const headers = main(page)
      .getByRole("columnheader")
      .filter({ hasText: /\S/ });
    const columns = [
      "Name",
      "Business Service",
      "Assessment",
      "Review",
      "Analysis",
      "Migration",
      "Tags",
      "Effort",
    ];
    const all = ["Row select", ...columns, "Row actions"];
    const dialog = page.getByRole("dialog");
    const open = () =>
      main(page).getByRole("button", { name: "Manage Columns" }).click();
    await expect(headers).toHaveText(all);

    await open();
    // The checkboxes have no accessible name.
    await dialog.getByRole("checkbox").nth(columns.indexOf("Effort")).uncheck();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(headers).toHaveText(all.filter((name) => name !== "Effort"));

    await open();
    await dialog.getByRole("button", { name: "Restore defaults" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(headers).toHaveText(all);
  });

  test("Analyze opens the wizard for the selected application", async ({
    page,
  }) => {
    const analyze = page.locator("#analyze-application");
    await expect(analyze).toBeDisabled();
    await page
      .getByRole("row", { name: /Customer Management/ })
      .getByRole("checkbox")
      .check();
    await analyze.click();
    await expect(
      page.getByRole("dialog", { name: /Application analysis/ })
    ).toContainText("Customer Management");
  });

  test("Review opens the review page", async ({ page }) => {
    await page
      .getByRole("row", { name: /Customer Management/ })
      .getByRole("button", { name: "Row actions" })
      .click();
    await page.getByRole("menuitem", { name: "Review" }).click();
    await expect(page).toHaveURL(/\/applications\/1\/review/);
    await expect(mainHeading(page)).toHaveText("Review");
  });
});

test("the application details page opens its general tabs", async ({
  page,
  pageErrors,
}) => {
  await gotoWorld(page, "/applications/1");
  for (const name of ["Tags", "Reports", "Review", "Tasks", "Platform"]) {
    const tab = page.getByRole("tab", { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(main(page).getByRole("tabpanel")).toBeVisible();
    await expect(errorBoundary(page)).toHaveCount(0);
  }
  expect(pageErrors).toEqual([]);
});

test("Archetypes: the drawer, its tabs and the create form open", async ({
  page,
  pageErrors,
}) => {
  await gotoWorld(page, "/archetypes");
  await page
    .getByRole("row", { name: /Java EE Application/ })
    .getByText("Java EE Application", { exact: true })
    .click();
  const drawer = page.getByRole("heading", {
    name: "Java EE Application",
    level: 2,
  });
  await expect(drawer).toBeVisible();
  for (const name of ["Target profiles", "Review", "Details"]) {
    const tab = page.getByRole("tab", { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
  }
  await page.getByRole("button", { name: /close drawer/i }).click();
  await expect(drawer).toHaveCount(0);
  await main(page)
    .getByRole("button", { name: "Create new archetype" })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

for (const [path, heading, role] of [
  ["/controls/stakeholders", "Controls", "architect"],
  ["/controls/stakeholder-groups", "Controls", "architect"],
  ["/controls/job-functions", "Controls", "architect"],
  ["/controls/business-services", "Controls", "architect"],
  ["/controls/tags", "Controls", "architect"],
  ["/migration-waves", "Migration waves", "architect"],
  ["/reports", "Reports", "architect"],
  ["/issues/all", "Issues", "architect"],
  ["/insights/all", "Insights", "architect"],
  ["/dependencies", "Dependencies", "architect"],
  ["/tasks", "Task Manager", "architect"],
  ["/migration-targets", "Custom migration targets", "architect"],
  ["/analysis-profiles", "Analysis Profiles", "architect"],
  ["/applications/application-imports", "Application imports", "architect"],
  ["/general", "General configuration", "admin"],
  ["/identities", "Credentials", "admin"],
  ["/repositories/git", "Git configuration", "admin"],
  ["/repositories/svn", "Subversion configuration", "admin"],
  ["/repositories/maven", "Maven configuration", "admin"],
  ["/proxies", "Proxy configuration", "admin"],
  ["/jira", "Jira configuration", "admin"],
  ["/assessment", "Assessment questionnaires", "admin"],
  ["/source-platforms", "Source platforms", "admin"],
  ["/asset-generators", "Generators", "admin"],
  ["/users", "Users", "admin"],
  ["/roles", "Roles", "admin"],
  ["/scopes", "Scopes", "admin"],
  ["/tokens", "Tokens", "admin"],
] as const) {
  test(`${path} renders`, async ({ page, pageErrors }) => {
    await gotoWorld(page, path, { role });
    await expect(mainHeading(page)).toHaveText(heading);
    await page.waitForLoadState("networkidle");
    await expect(errorBoundary(page)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
}
