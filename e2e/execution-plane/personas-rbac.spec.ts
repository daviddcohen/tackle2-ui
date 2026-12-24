/** The perspectives a role is offered. */
import { expect, gotoWorld, perspectiveToggle, test } from "../support";

test("a migrator has no Administration perspective", async ({ page }) => {
  await gotoWorld(page, "/applications", { role: "migrator" });
  await perspectiveToggle(page).click();
  await expect(page.getByRole("listbox").getByRole("option")).toHaveText([
    "Migration",
  ]);
});
