/**
 * Routes that open the inventory instead: a retired one, and those the role may
 * not see.
 */
import { expect, gotoWorld, mainHeading, test } from "../support";

test("a retired route opens the inventory without its query", async ({
  page,
}) => {
  // The dev-preview agentic console had this page.
  await gotoWorld(page, "/workflow-runs", { params: { filters: "x" } });
  await expect(mainHeading(page)).toHaveText("Application inventory");
  await expect(page).toHaveURL(/\/applications$/);
});

for (const path of ["/models", "/providers", "/identities"]) {
  test(`an architect who opens ${path} lands on the inventory`, async ({
    page,
  }) => {
    await gotoWorld(page, path, { role: "architect" });
    await expect(mainHeading(page)).toHaveText("Application inventory");
    await expect(page).toHaveURL(/\/applications(\?|$)/);
  });
}
