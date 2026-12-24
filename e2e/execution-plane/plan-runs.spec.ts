import {
  AGENTIC_STATUS,
  expect,
  expectNoBrokenText,
  gotoPlanRun,
  main,
  planRunRow,
  planRunRows,
  readPlanRun,
  test,
  toast,
} from "../support";

test.describe("Cancel run", () => {
  test("cancels a run from its page: it stays, Canceled, and can then be deleted", async ({
    page,
    pageErrors,
  }) => {
    const name = await gotoPlanRun(
      page,
      "spring-boot-to-quarkus",
      "Notification Service",
      { scenario: "running", stage: 2 }
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `Plan run ${name}`
    );
    const before = await readPlanRun(page, name);
    const stopped = before.stages.find(({ phase }) => phase === "Running");
    expect(stopped, "a stage running").toBeDefined();

    await page.getByRole("button", { name: "Actions" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Delete" })
    ).toHaveAttribute("aria-disabled", "true");
    await page.getByRole("menuitem", { name: "Cancel run" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: /Cancel plan run\?/ })
    ).toBeVisible();
    await expect(dialog).toContainText("Commits already pushed stay.");
    await dialog.getByRole("button", { name: "Cancel run" }).click();
    await expect(dialog).toBeHidden();
    await expect(main(page).locator(AGENTIC_STATUS).first()).toHaveText(
      "Canceled"
    );

    const after = await readPlanRun(page, name);
    expect(after.phase).toBe("Cancelled");
    expect(
      after.stages.find(({ name: stage }) => stage === stopped!.name)?.phase
    ).toBe("Cancelled");
    expect(after.workflowRun.spec).toMatchObject({ cancel: true });

    await page.getByRole("button", { name: "Actions" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Cancel run" })
    ).toHaveCount(0);
    await expectNoBrokenText(main(page));
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(
      dialog.getByRole("heading", { name: /Delete plan run\?/ })
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Delete" }).click();

    await expect(page).toHaveURL(({ pathname }) => pathname === "/plan-runs");
    await expect(toast(page, "1 plan run deleted")).toBeVisible();
    // Another run's row shows that the list has loaded.
    await expect(planRunRows(page).first()).toBeVisible();
    await expect(planRunRow(page, name)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
