/**
 * Changing one target profile leaves everything else as it was, and the
 * archetype's drawer leads to a profile's row.
 */
import type { Locator, Page } from "@playwright/test";

import {
  dialog,
  expect,
  expectHealthy,
  gotoWorld,
  main,
  rowActions,
  rowByText,
  spaNavigate,
  test,
  toast,
} from "../support";

const PROFILE = "Quarkus 3.x";
// Used by OpenJDK 21 on OpenShift (Java EE Application) and Java 8 on
// OpenShift (Legacy Java Application).
const SHARED_PLAN = "Java lift and shift";
const PAGE = "/archetypes/1/target-profiles";

const menuItem = (page: Page, name: string) =>
  page.getByRole("menuitem", { name, exact: true });

/** The row's cell under `column` (cells are labelled by their column). */
const cell = (row: Locator, column: string) =>
  row.locator(`td[data-label="${column}"]`);

const openAction = async (page: Page, kebab: Locator, action: string) => {
  await kebab.click();
  await menuItem(page, action).click();
};

test("a renamed profile keeps its plan, skills and generators", async ({
  page,
  diagnostics,
}) => {
  await gotoWorld(page, PAGE);
  // Find the row by its position, because its name changes.
  const row = main(page).locator("tbody tr").first();
  await expect(cell(row, "Name")).toHaveText(PROFILE);
  const kebab = rowActions(row);
  await openAction(page, kebab, "Rename");
  const rename = dialog(page, "Rename target profile");
  await rename.getByRole("textbox", { name: /^Name/ }).fill("Quarkus 3.15");
  await rename.getByRole("button", { name: "Save" }).click();

  await expect(cell(row, "Name")).toHaveText("Quarkus 3.15");
  await expect(cell(row, "Generators")).toHaveText("OpenShift manifests");
  await expect(cell(row, "Migration plan")).toHaveText("Java EE to Quarkus");
  await expect(
    cell(row, "Skills").getByRole("link", { name: "Quarkus best practices" })
  ).toBeVisible();
  await expect(kebab).toBeFocused();
  expectHealthy(diagnostics);
});

test("a plan given to one profile stays on the other archetype's", async ({
  page,
  diagnostics,
}) => {
  await gotoWorld(page, PAGE);
  const row = rowByText(page, PROFILE);
  await openAction(page, rowActions(row), "Change migration plan");
  const change = dialog(page, "Change migration plan");
  await change
    .getByRole("combobox", { name: /^Migration plan/ })
    .selectOption({ label: SHARED_PLAN });
  await change.getByRole("button", { name: "Save" }).click();
  await expect(cell(row, "Migration plan")).toHaveText(SHARED_PLAN);

  await spaNavigate(page, "/archetypes/3/target-profiles");
  await expect(
    cell(rowByText(page, "Java 8 on OpenShift"), "Migration plan")
  ).toHaveText(SHARED_PLAN);
  await spaNavigate(page, "/migration-plans");
  await expect(rowByText(page, SHARED_PLAN)).toContainText("3 target profiles");
  expectHealthy(diagnostics);
});

test("deleting a profile names its plan, and leaves the plan's other profile", async ({
  page,
  diagnostics,
}) => {
  await gotoWorld(page, PAGE);
  const profile = "OpenJDK 21 on OpenShift";
  const row = rowByText(page, profile);
  await openAction(page, rowActions(row), "Delete");
  const confirm = dialog(page, "Confirm dialog");
  await expect(confirm).toContainText(
    `${profile} will be deleted. New runs of ${SHARED_PLAN} no longer use it`
  );
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(toast(page, `Target profile ${profile} deleted`)).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(
    main(page).getByRole("button", { name: "Create target profile" })
  ).toBeFocused();

  await spaNavigate(page, "/migration-plans");
  await expect(rowByText(page, SHARED_PLAN)).toContainText(
    "Java 8 on OpenShift (Legacy Java Application)"
  );
  expectHealthy(diagnostics);
});

test("the archetype's drawer links a profile to its row, and Back reopens the tab", async ({
  page,
}) => {
  await gotoWorld(page, "/archetypes");
  await rowByText(page, "Java EE Application")
    .getByText("Java EE Application", { exact: true })
    .click();
  const drawer = page.locator("#page-drawer-content");
  const tab = drawer.getByRole("tab", { name: "Target profiles", exact: true });
  await tab.click();
  await drawer.getByRole("link", { name: PROFILE, exact: true }).click();
  const selected = main(page).locator("tr.pf-m-selected");
  await expect(cell(selected, "Name")).toHaveText(PROFILE);
  await expect(selected).toBeFocused();
  await page.goBack();
  await expect(tab).toHaveAttribute("aria-selected", "true");
});

test.describe("at 1440 px", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("long names wrap, so the row actions stay in view", async ({ page }) => {
    await gotoWorld(page, "/archetypes/3/target-profiles", {
      scenario: "scale",
    });
    const kebab = rowActions(main(page).locator("tbody tr").first());
    await expect(kebab).toBeVisible();
    const box = await kebab.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(1440);
  });
});
