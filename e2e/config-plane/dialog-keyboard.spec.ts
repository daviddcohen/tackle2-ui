/** Using the agentic dialogs with the keyboard: focus and menus. */
import {
  dialog,
  expect,
  gotoWorld,
  main,
  pickMulti,
  pickTypeahead,
  test,
} from "../support";

test("Tab stays in the dialog after options were picked with the mouse", async ({
  page,
}) => {
  await gotoWorld(page, "/agents", { role: "admin" });
  await main(page).getByRole("button", { name: "Create agent" }).click();
  const form = dialog(page, "Create agent");
  await pickTypeahead(page, "gateway-select-toggle", "GPT-4o");
  await pickMulti(page, "skills-select-toggle", ["Quarkus best practices"]);
  for (let press = 0; press < 20; press++) {
    await page.keyboard.press("Tab");
    // The first Tab closes the menu.
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(form.locator(":focus")).toHaveCount(1);
  }
});

test("the type of a model provider can be chosen with the keyboard", async ({
  page,
}) => {
  await gotoWorld(page, "/providers", { role: "admin" });
  await main(page)
    .getByRole("button", { name: "Create model provider" })
    .click();
  const type = dialog(page).getByRole("button", { name: /^Provider type: / });
  await type.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const second = page.getByRole("option").nth(1);
  await expect(second).toBeFocused();
  const name = await second.innerText();
  await page.keyboard.press("Enter");
  await expect(type).toHaveText(name);
});
