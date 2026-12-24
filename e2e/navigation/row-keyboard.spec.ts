/** Keyboard: a clickable row leaves Enter to the menu and the links inside it. */
import { expect, gotoWorld, mainHeading, rowActions, test } from "../support";

test("Enter opens a row's menu, or the drawer on the row itself", async ({
  page,
}) => {
  await gotoWorld(page, "/archetypes");
  const row = page.getByRole("row", { name: /Java EE Application/ });
  const drawer = page.getByRole("heading", {
    name: "Java EE Application",
    level: 2,
  });
  await rowActions(row).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem").first()).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await page.keyboard.press("Escape");
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(drawer).toBeVisible();
});

test("Enter on a link inside a row follows the link", async ({ page }) => {
  await gotoWorld(page, "/applications");
  await page
    .getByRole("link", { name: "Customer Management", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(mainHeading(page)).toHaveText("Customer Management");
});
