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
