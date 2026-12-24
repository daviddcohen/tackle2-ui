/** A page whose entity does not exist, cannot be read, or is deleted while open. */
import {
  breadcrumb,
  expect,
  expectVisibleWithinClock,
  gotoPlanRun,
  gotoWorld,
  hubAgenticRequest,
  mainHeading,
  test,
} from "../support";

for (const [path, title, list] of [
  ["/migration-plans/gone", "Migration plan not found", "Migration plans"],
  ["/plan-runs/gone/stages/1", "Plan run not found", "Plan runs"],
  ["/skills/collections/99999", "Skill collection not found", "Skills"],
  ["/applications/99999", "Application not found", "Applications"],
] as const) {
  test(`${path} says so and links to its list`, async ({ page }) => {
    await gotoWorld(page, path);
    await expect(mainHeading(page)).toHaveText(title);
    await breadcrumb(page)
      .getByRole("link", { name: list, exact: true })
      .click();
    await expect(mainHeading(page)).not.toHaveText(title);
  });
}

test("a page that cannot be read is not called missing", async ({ page }) => {
  await page.clock.install();
  await gotoWorld(page, "/plan-runs/any-run", { apiError: true });
  await expectVisibleWithinClock(page, page.getByText("Unable to connect"));
  await expect(page.getByText(/not found/i)).toHaveCount(0);
});

test("a stage page says when its run is deleted", async ({ page }) => {
  await page.clock.install();
  const run = await gotoPlanRun(
    page,
    "java-ee-to-quarkus",
    "Claims Processing",
    { scenario: "running" },
    "/stages/prepare-proposal"
  );
  await expect(mainHeading(page)).toHaveText(/^prepare.proposal$/i);
  await hubAgenticRequest(page, "DELETE", `/workflowruns/${run}`);
  await expectVisibleWithinClock(
    page,
    page.getByRole("heading", { level: 1, name: "Plan run not found" })
  );
});
