/** The inventory's Migration column and its filter. */
import {
  expect,
  gotoWorld,
  inventoryRow,
  migrationCell,
  test,
  waitForInventory,
} from "../support";

test("each application shows its migration status", async ({ page }) => {
  await gotoWorld(page, "/applications", { scenario: "configured" });
  await waitForInventory(page);
  for (const [application, status] of [
    ["Customer Management", "Ready to start"],
    ["Batch Settlement", "Action required"],
    ["Claims Processing", "Succeeded"],
  ])
    await expect(
      migrationCell(page, application).getByRole("link", {
        name: status,
        exact: true,
      })
    ).toHaveAttribute("href", /\/applications\/\d+\?tab=migration/);
});

test("the status filter finds applications no plan can run on", async ({
  page,
}) => {
  await gotoWorld(page, "/applications", { scenario: "configured" });
  await waitForInventory(page);
  await page.getByRole("button", { name: "Name" }).first().click();
  await page.getByRole("menuitem", { name: "Migration status" }).click();
  await page.getByRole("combobox", { name: "Type to filter" }).click();
  await page.getByRole("menuitem", { name: "Not configured" }).click();
  await expect(inventoryRow(page, "Settlement Desktop API")).toBeVisible();
  await expect(inventoryRow(page, "Customer Management")).toHaveCount(0);
});

test("an inventory with no applications finishes loading", async ({ page }) => {
  await gotoWorld(page, "/applications", { scenario: "initial" });
  await expect(
    page.getByRole("button", { name: "Create Application" })
  ).toBeVisible();
});
