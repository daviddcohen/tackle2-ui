/**
 * From the page a user starts at, through the Run migration plan dialog, to
 * the runs it started. What the dialog's steps show is unit-tested.
 */
import type { Locator, Page } from "@playwright/test";

import {
  APPLICATION_LABEL,
  type WorkflowRun,
  dialog,
  expect,
  goToRunSkills,
  gotoWorld,
  planRunRow,
  planRunRows,
  readPlanRun,
  readPlanRuns,
  recordWorkflowRunCreates,
  runAndLand,
  runDialogNext,
  runDialogTable,
  runReviewTable,
  startRuns,
  test,
} from "../support";

const runFromActions = async (page: Page, item: string) => {
  await page.getByRole("button", { name: "Actions" }).click();
  await page.getByRole("menuitem", { name: item }).click();
};

const tickedRows = (runDialog: Locator) =>
  runDialogTable(runDialog).locator("tbody input[type=checkbox]:checked");

/** The plan each posted run names, by application id. */
const plansByApplication = (creates: WorkflowRun[]) =>
  Object.fromEntries(
    creates.map(({ metadata, spec }) => [
      Number(metadata.labels?.[APPLICATION_LABEL]),
      spec.workflowRef,
    ])
  );

test.describe("Start migration journey", () => {
  test("a plan whose agent has no model runs on the one chosen", async ({
    page,
  }) => {
    // The scale world has such a plan. Stage 3: before any start.
    await gotoWorld(page, "/migration-plans/cobol-to-java", {
      scenario: "scale",
      stage: 3,
    });
    await runFromActions(page, "Run migration plan");
    const runDialog = dialog(page, "Run migration plan");
    // No target profile leads to the plan, so the table opens empty.
    await runDialog
      .getByRole("button", { name: "Clear all filters" })
      .first()
      .click();
    await runDialogTable(runDialog)
      .getByRole("checkbox", { disabled: false })
      .first()
      .check();
    const creates = recordWorkflowRunCreates(page);
    await goToRunSkills(runDialog);
    await runDialog.getByRole("button", { name: /^Model: / }).click();
    await page.getByRole("option", { name: /^GPT-4o / }).click();
    await runDialogNext(runDialog).click();
    await expect(runReviewTable(runDialog)).toContainText("GPT-4o");

    const [name] = await runAndLand(runDialog);
    expect(creates.map(({ spec }) => spec.gateway)).toEqual(["2"]);
    expect((await readPlanRun(page, name)).phase).not.toBe("Failed");
  });

  test("from a plan's page, then Run again right after a cancel", async ({
    page,
  }) => {
    await gotoWorld(page, "/migration-plans/java-lift-and-shift", {
      scenario: "configured",
    });
    await runFromActions(page, "Run migration plan");
    const runDialog = dialog(page, "Run migration plan");
    await expect(tickedRows(runDialog)).not.toHaveCount(0);
    const [name] = await runAndLand(runDialog);

    await planRunRow(page, name)
      .getByRole("link", { name, exact: true })
      .click();
    await runFromActions(page, "Cancel run");
    await dialog(page).getByRole("button", { name: "Cancel run" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    // What was read while the run was in progress is read again first.
    await runFromActions(page, "Run again");
    await expect(runDialogTable(runDialog).locator("tbody tr")).toHaveCount(1);
    await expect(tickedRows(runDialog)).toHaveCount(1);
    await expect(runDialogNext(runDialog)).toBeEnabled();
  });

  test("Run again of runs of two plans reruns each application's own plan", async ({
    page,
  }) => {
    await gotoWorld(page, "/plan-runs", { scenario: "configured" });
    const runs = await readPlanRuns(page);
    await expect(planRunRows(page)).toHaveCount(runs.length);
    // Two runs that ended, of two plans, each its application's only one.
    const ended = runs.filter(
      ({ phase, applicationId }) =>
        ["Succeeded", "Failed", "Cancelled"].includes(phase) &&
        runs.filter((run) => run.applicationId === applicationId).length === 1
    );
    const first = ended[0];
    const second = ended.find(({ planId }) => planId !== first.planId)!;

    const creates = recordWorkflowRunCreates(page);
    for (const { name } of [first, second])
      await planRunRow(page, name).getByRole("checkbox").check();
    await page.getByRole("button", { name: "Plan run actions" }).click();
    await page.getByRole("menuitem", { name: "Run again" }).click();
    await startRuns(dialog(page, "Run migration plan"));
    await expect(
      planRunRows(page).getByRole("checkbox", { checked: true })
    ).toHaveCount(0);
    expect(creates).toHaveLength(2);
    expect(plansByApplication(creates)).toEqual({
      [first.applicationId!]: first.planId,
      [second.applicationId!]: second.planId,
    });
  });
});
