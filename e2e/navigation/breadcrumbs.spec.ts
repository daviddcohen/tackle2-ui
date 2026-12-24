/**
 * A page's breadcrumb is its place in the hierarchy, whatever linked to it.
 * Browser Back is the way back to the page the user came from.
 */
import {
  breadcrumb,
  breadcrumbTitles,
  expect,
  gotoPlanRun,
  gotoWorld,
  main,
  mainHeading,
  test,
} from "../support";

test("a stage opened from an agent sits under its plan run", async ({
  page,
}) => {
  // Agent 9, Java Code Migrator, has run a stage in the mock's plan runs.
  await gotoWorld(page, "/agents/9?tab=runs");
  await main(page).locator('a[href*="/stages/"]').first().click();
  await expect(page).toHaveURL(/\/plan-runs\/[^/]+\/stages\//);
  const [, run] = /\/plan-runs\/([^/]+)/.exec(page.url())!;
  await expect
    .poll(() => breadcrumbTitles(page))
    .toEqual(["Plan runs", run, await mainHeading(page).innerText()]);
  await page.goBack();
  await expect(page).toHaveURL(/\/agents\/9\?.*tab=runs/);
});

test("Back returns to the list as it was filtered", async ({ page }) => {
  await gotoWorld(page, "/agents");
  const filter = page.getByRole("searchbox", { name: "Name filter" });
  await filter.fill("Code Migrator");
  await filter.press("Enter");
  const agent = main(page).getByRole("link", {
    name: "Code Migrator",
    exact: true,
  });
  await expect(page).toHaveURL(/filters/);
  await agent.click();
  await expect(mainHeading(page)).toHaveText("Code Migrator");
  await page.goBack();
  await expect(page).toHaveURL(/filters/);
  await expect(agent).toBeVisible();
});

for (const [path, trail] of [
  [
    "/migration-plans/java-ee-to-quarkus",
    ["Migration plans", "Java EE to Quarkus"],
  ],
  ["/skills/1", ["Skills", "Spring Boot to Quarkus migration"]],
  ["/skills/collections/1", ["Skills", "Java modernization foundation"]],
  ["/applications/1", ["Applications", "Customer Management"]],
  [
    "/archetypes/1/target-profiles",
    ["Archetypes", "Java EE Application", "Target profiles"],
  ],
] as const)
  test(`the trail of ${path}`, async ({ page }) => {
    await gotoWorld(page, path);
    await expect.poll(() => breadcrumbTitles(page)).toEqual(trail);
  });

test("the crumb of a target profile's archetype opens its drawer", async ({
  page,
}) => {
  await gotoWorld(page, "/archetypes/1/target-profiles");
  await breadcrumb(page)
    .getByRole("link", { name: "Java EE Application" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Java EE Application", level: 2 })
  ).toBeVisible();
});

test("a three-level trail fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoPlanRun(
    page,
    "java-ee-to-quarkus",
    "Claims Processing",
    {},
    "/stages/prepare-proposal"
  );
  await expect(breadcrumb(page)).toContainText("Prepare proposal");
  const box = (await breadcrumb(page).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(375);
});
