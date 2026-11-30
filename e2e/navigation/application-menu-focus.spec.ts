/**
 * Keyboard: a dialog opened from an application menu gives focus back to
 * the menu's toggle when it closes, on the inventory row kebab, the
 * inventory toolbar kebab and the details page's Actions menu.
 *
 * Known defect (see e2e/README.md "Known open issues"): the shared row and
 * details menu items open their dialogs straight from the menu, so when the
 * dialog closes focus falls back to the page instead of the toggle. Manage
 * skills, which opens its dialog after the menu has closed, already gets it
 * right. Those cases are marked `test.fail`.
 */
import type { Locator, Page } from "@playwright/test";

import {
  dialog,
  expect,
  gotoWorld,
  main,
  mainHeading,
  rowActions,
  rowByText,
  test,
  waitForInventory,
} from "../support";

const APPLICATION = "Customer Management";
const FOCUS_LOST = "focus falls back to the page when the dialog closes";

/** The shared menu items that do not give focus back yet. */
const LOSES_FOCUS = new Set([
  "Edit",
  "Run migration plan",
  "Manage dependencies",
  "Manage credentials",
  "Delete",
]);

/** Opens `item` from the menu `toggle` opens, all from the keyboard, then closes the dialog with Escape. */
const openAndClose = async (page: Page, toggle: Locator, item: string) => {
  await toggle.focus();
  await page.keyboard.press("Enter");
  const entry = page.getByRole("menuitem", { name: item, exact: true });
  await expect(entry).toBeVisible();
  await entry.focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(toggle).toBeFocused();
};

test.describe("Application inventory row kebab", () => {
  for (const item of [
    "Run migration plan",
    "Manage dependencies",
    "Manage credentials",
    "Manage skills",
    "Delete",
  ]) {
    test(`${item} gives focus back to the kebab`, async ({ page }) => {
      test.fail(LOSES_FOCUS.has(item), FOCUS_LOST);
      await gotoWorld(page, "/applications");
      await waitForInventory(page);
      await openAndClose(page, rowActions(rowByText(page, APPLICATION)), item);
    });
  }
});

test.describe("Application inventory toolbar kebab", () => {
  for (const item of ["Run migration plan", "Manage credentials", "Delete"]) {
    test(`${item} gives focus back to the kebab`, async ({ page }) => {
      await gotoWorld(page, "/applications");
      await waitForInventory(page);
      await rowByText(page, APPLICATION).getByRole("checkbox").check();
      await openAndClose(
        page,
        main(page).getByRole("button", { name: "Application actions" }),
        item
      );
    });
  }
});

test.describe("Application details Actions menu", () => {
  for (const item of [
    "Edit",
    "Manage dependencies",
    "Manage credentials",
    "Manage skills",
    "Delete",
  ]) {
    test(`${item} gives focus back to the Actions toggle`, async ({ page }) => {
      test.fail(LOSES_FOCUS.has(item), FOCUS_LOST);
      await gotoWorld(page, "/applications/1");
      await expect(mainHeading(page)).toHaveText(APPLICATION);
      await openAndClose(
        page,
        main(page).getByRole("button", { name: "Actions", exact: true }),
        item
      );
    });
  }
});
