/** The tabs of the application details page, kept in the URL. */
import {
  bootMockApi,
  expect,
  gotoWorld,
  main,
  mainHeading,
  planRunRow,
  planRunRows,
  spaNavigate,
  startWorkflowRun,
  test,
} from "../support";

test("an application opens from the inventory, and a reload keeps its tab", async ({
  page,
}) => {
  await gotoWorld(page, "/applications");
  await main(page)
    .getByRole("link", { name: "Customer Management", exact: true })
    .click();
  await expect(mainHeading(page)).toHaveText("Customer Management");
  const tab = page.getByRole("tab", { name: "Plan runs", exact: true });
  await tab.click();
  await expect(page).toHaveURL(/tab=plan-runs/);
  await page.reload();
  await expect(tab).toHaveAttribute("aria-selected", "true");
});

test("on a phone the open tab is scrolled into view", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoWorld(page, "/applications/1?tab=plan-runs");
  await expect(
    page.getByRole("tab", { name: "Plan runs", selected: true })
  ).toBeInViewport({ ratio: 1 });
});

test("the first Tab key press on an application page reaches Skip to content", async ({
  page,
}) => {
  await gotoWorld(page, "/applications/1", { params: { tab: "tags" } });
  await expect(
    page.getByRole("tab", { name: "Tags", selected: true })
  ).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" })
  ).toBeFocused();
});

test("a new run is the latest on Migration and a row on Plan runs", async ({
  page,
}) => {
  await bootMockApi(page);
  // Partner Portal has one run, which failed.
  const name = await startWorkflowRun(page, {
    planId: "java-lift-and-shift",
    applicationId: 7,
  });
  await spaNavigate(page, "/applications/7?tab=migration");
  await expect(
    main(page)
      .getByRole("region", { name: "Latest plan run" })
      .getByRole("link", { name, exact: true })
  ).toBeVisible();
  await page.getByRole("tab", { name: "Plan runs", exact: true }).click();
  await expect(planRunRows(page)).toHaveCount(2);
  await expect(planRunRow(page, name)).toBeVisible();
});
