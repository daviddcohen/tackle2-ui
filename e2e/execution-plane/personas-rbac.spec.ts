/**
 * Role -> masquerade preset: platformEngineer=admin, enterpriseArchitect=architect,
 * hubMigrator=migrator (client/src/auth/roles-to-scopes.ts). All three hold
 * agentic.workflowruns:post; only admin/architect hold agentic.workflows write.
 */
import {
  type Role,
  expect,
  gotoWorld,
  inventoryRow,
  perspectiveToggle,
  stageLinks,
  test,
  waitForInventory,
} from "../support";

const roles: { role: Role; canEditPlans: boolean }[] = [
  { role: "admin", canEditPlans: true },
  { role: "architect", canEditPlans: true },
  { role: "migrator", canEditPlans: false },
];

for (const { role, canEditPlans } of roles) {
  test.describe(`${role} execution access`, () => {
    test("can start migrations from row and bulk actions", async ({ page }) => {
      await gotoWorld(page, "/applications", {
        scenario: "configured",
        role,
      });
      await waitForInventory(page);
      await inventoryRow(page, "Customer Management")
        .getByRole("button", { name: "Row actions" })
        .click();
      await expect(
        page.getByRole("menuitem", { name: "Run migration plan" })
      ).toBeEnabled();
      await page.keyboard.press("Escape");
      await inventoryRow(page, "Customer Management")
        .getByRole("checkbox")
        .check();
      await page.getByRole("button", { name: "Application actions" }).click();
      await expect(
        page.getByRole("menuitem", { name: "Run migration plan" })
      ).toBeEnabled();
    });

    test(`plan configuration is ${canEditPlans ? "editable" : "read only"}`, async ({
      page,
    }) => {
      await gotoWorld(page, "/migration-plans", {
        scenario: "configured",
        role,
      });
      await expect(
        page.getByRole("link", { name: "Java EE to Quarkus", exact: true })
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Create migration plan" })
      ).toHaveCount(canEditPlans ? 1 : 0);
      // Every role can run plans, so each row has a menu; without the
      // plan write scope it holds only Run migration plan.
      await expect(
        page.getByRole("button", { name: /Kebab toggle/ })
      ).toHaveCount(8);
      await page
        .getByRole("button", { name: /Kebab toggle/ })
        .first()
        .click();
      await expect(page.getByRole("menuitem")).toHaveText(
        canEditPlans
          ? ["Edit", "Run migration plan", "Delete"]
          : ["Run migration plan"]
      );
      await page.keyboard.press("Escape");
      await page
        .getByRole("link", { name: "Java EE to Quarkus", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { level: 1, name: "Java EE to Quarkus" })
      ).toBeVisible();
      await page.getByRole("button", { name: "Actions" }).click();
      await expect(page.getByRole("menuitem")).toHaveText(
        canEditPlans
          ? ["Edit", "Run migration plan", "Delete"]
          : ["Run migration plan"]
      );
    });

    test("can open plan runs and stage runs", async ({ page }) => {
      await gotoWorld(page, "/plan-runs", { scenario: "configured", role });
      await page.getByRole("link", { name: /Run #1/ }).click();
      await stageLinks(page).first().click();
      await expect(page).toHaveURL(/\/plan-runs\/1\/stages\/\d+(\?|$)/);
    });
  });
}

test("migrator lands on the inventory and has no Administration perspective", async ({
  page,
}) => {
  await gotoWorld(page, "/applications", {
    scenario: "configured",
    role: "migrator",
  });
  await waitForInventory(page);
  await perspectiveToggle(page).click();
  await expect(page.getByRole("option", { name: "Migration" })).toBeVisible();
  await expect(
    page
      .getByRole("option", { name: "Administration" })
      .or(page.getByRole("menuitem", { name: "Administration" }))
  ).toHaveCount(0);
});
