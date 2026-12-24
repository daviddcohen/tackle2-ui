/** The sidebar: the Agentic migration group, and what each perspective holds. */
import {
  expect,
  expectNavCurrent,
  gotoWorld,
  mainHeading,
  perspectiveToggle,
  sidebar,
  test,
} from "../support";

test("each item of the Agentic migration group opens its page", async ({
  page,
}) => {
  await gotoWorld(page, "/applications", { role: "migrator" });
  const items = sidebar(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: "Agentic migration" }) })
    .getByRole("link");
  const names = ["Migration plans", "Plan runs", "Agents", "Skills"];
  await expect(items).toHaveText(names);
  for (const name of names) {
    await items.filter({ hasText: name }).click();
    await expect(mainHeading(page)).toHaveText(name);
    await expectNavCurrent(page, name);
  }
});

test("a detail page highlights the item of its list", async ({ page }) => {
  await gotoWorld(page, "/skills/collections/1");
  await expect(mainHeading(page)).toHaveText("Java modernization foundation");
  await expectNavCurrent(page, "Skills");
});

test("an admin finds Model providers and Models under Administration", async ({
  page,
}) => {
  await gotoWorld(page, "/applications", { role: "admin" });
  const models = sidebar(page).getByRole("link", {
    name: "Models",
    exact: true,
  });
  await expect(mainHeading(page)).toHaveText("Application inventory");
  await expect(models).toHaveCount(0);

  await perspectiveToggle(page).click();
  await page.getByRole("option", { name: "Administration" }).click();
  await expect(mainHeading(page)).toHaveText("General configuration");
  await sidebar(page)
    .getByRole("link", { name: "Model providers", exact: true })
    .click();
  await expect(mainHeading(page)).toHaveText("Model providers");
  await models.click();
  await expect(mainHeading(page)).toHaveText("Models");
  await expectNavCurrent(page, "Models");
  await expect(perspectiveToggle(page)).toHaveText("Administration");
});

test("a migrator has no Administration perspective", async ({ page }) => {
  await gotoWorld(page, "/applications", { role: "migrator" });
  await perspectiveToggle(page).click();
  await expect(page.getByRole("listbox").getByRole("option")).toHaveText([
    "Migration",
  ]);
});
