/** Keyboard: a dialog opened from an application menu gives focus back to the menu's toggle. */
import type { Locator, Page } from "@playwright/test";

import {
  dialog,
  expect,
  gotoWorld,
  main,
  rowActions,
  rowByText,
  test,
} from "../support";

const APPLICATION = "Customer Management";

const openAndClose = async (page: Page, toggle: Locator, item: string) => {
  await toggle.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: item, exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(toggle).toBeFocused();
};

test("inventory row menu", async ({ page }) => {
  await gotoWorld(page, "/applications");
  const toggle = rowActions(rowByText(page, APPLICATION));
  await openAndClose(page, toggle, "Run migration plan");
  await openAndClose(page, toggle, "Delete");
});

test("inventory toolbar menu", async ({ page }) => {
  await gotoWorld(page, "/applications");
  await rowByText(page, APPLICATION).getByRole("checkbox").check();
  await openAndClose(
    page,
    main(page).getByRole("button", { name: "Application actions" }),
    "Run migration plan"
  );
});

test("details page menu", async ({ page }) => {
  await gotoWorld(page, "/applications/1");
  await openAndClose(
    page,
    main(page).getByRole("button", { name: "Actions", exact: true }),
    "Manage skills"
  );
});
