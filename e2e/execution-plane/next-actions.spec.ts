import type { Page } from "@playwright/test";

import {
  approveButton,
  expect,
  goToRunReview,
  gotoPlanRun,
  gotoWorld,
  main,
  migrationCell,
  planRunNameOf,
  planRunRow,
  readPlanRun,
  runAndLand,
  runDialogNext,
  test,
  waitForInventory,
} from "../support";

/** Opens the Migration tab of Customer Management from its inventory status. */
const openFromStatus = async (page: Page, status: string) => {
  await migrationCell(page, "Customer Management")
    .getByRole("link", { name: status, exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Customer Management"
  );
  await expect(
    page.getByRole("tab", { name: "Migration", selected: true })
  ).toBeVisible();
};

test.describe("Migration next actions", () => {
  test("a run that waits is approved from the application, and opens from there", async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { scenario: "actionRequired" });
    await waitForInventory(page);
    const name = await planRunNameOf(
      page,
      "java-ee-to-quarkus",
      "Customer Management"
    );
    await openFromStatus(page, "Action required");
    await approveButton(page).click();
    const confirm = page.getByRole("dialog");
    await expect(
      confirm.getByRole("heading", { name: /Approve and start Migrate\?$/ })
    ).toBeVisible();
    await confirm.getByRole("button", { name: "Approve and continue" }).click();
    await expect(
      page.getByText(/Prepare proposal approved for Customer Management$/)
    ).toBeVisible();
    await expect(approveButton(page)).toHaveCount(0);

    await main(page).getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `Plan run ${name}`
    );
  });

  test("a run that waits is rejected from the application, and fails", async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { scenario: "actionRequired" });
    await waitForInventory(page);
    await openFromStatus(page, "Action required");
    await main(page)
      .getByRole("button", { name: "Reject", exact: true })
      .click();
    const confirm = page.getByRole("dialog");
    await expect(confirm).toContainText("This action cannot be undone.");
    await confirm.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(
      page.getByText(/Prepare proposal rejected for Customer Management$/)
    ).toBeVisible();
    // The alert is the first heading under that of the section.
    await expect(
      main(page)
        .getByRole("region", { name: "Latest plan run" })
        .getByRole("heading")
        .nth(1)
    ).toHaveText(/ failed$/);
  });

  test("Run again starts a new run of the failed run's plan on a fresh branch", async ({
    page,
  }) => {
    const failed = await gotoPlanRun(
      page,
      "spring-boot-to-quarkus",
      "Notification Service",
      { scenario: "failed" }
    );
    const failedRun = await readPlanRun(page, failed);
    await page
      .getByRole("button", { name: "Run again", exact: true })
      .first()
      .click();
    const runDialog = page.getByRole("dialog", { name: "Run migration plan" });
    await runDialogNext(runDialog).click();
    await goToRunReview(runDialog);
    const [name, ...others] = await runAndLand(runDialog);
    expect(others).toHaveLength(0);
    expect(name).not.toBe(failed);
    await expect(planRunRow(page, name)).toContainText("Notification Service");
    const started = await readPlanRun(page, name);
    expect(started.planId).toBe(failedRun.planId);
    expect(started.targetProfile?.id).toBe(failedRun.targetProfile?.id);
    expect(started.targetBranch).not.toBe(failedRun.targetBranch);
  });
});
