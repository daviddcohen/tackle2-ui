/**
 * From the page a user starts at, through the Run migration plan dialog, to
 * the runs it started. What the dialog's steps show is unit-tested.
 */
import type { Locator, Page } from "@playwright/test";

import {
  APPLICATION_LABEL,
  type WorkflowRun,
  choosePlanForAll,
  dialog,
  expect,
  goToRunSkills,
  gotoWorld,
  main,
  openBulkRunMigration,
  pickTypeahead,
  planRunRow,
  planRunRows,
  readPlanRun,
  readPlanRuns,
  recordWorkflowRunCreates,
  runAndLand,
  runDialogNext,
  runDialogTable,
  runSkillsTable,
  selectPlan,
  skillNameOf,
  startRuns,
  targetProfileMenu,
  test,
  waitForInventory,
} from "../support";

const LIFT_AND_SHIFT = "Java lift and shift";
/** Two of its target profiles use Java lift and shift. */
const WORKBENCH = "Underwriting Workbench";

const openInventory = async (page: Page) => {
  await gotoWorld(page, "/applications", { scenario: "configured" });
  await waitForInventory(page);
};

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
  test("one application: the run has the plan, branch, target profile and skills chosen, and Back returns to the inventory", async ({
    page,
  }) => {
    await openInventory(page);
    const creates = recordWorkflowRunCreates(page);
    await main(page)
      .getByRole("button", { name: "Go to next page" })
      .first()
      .click();
    const runDialog = await openBulkRunMigration(page, [WORKBENCH]);
    await selectPlan(runDialog, LIFT_AND_SHIFT);
    await runDialog
      .getByRole("textbox", { name: /Target branch/ })
      .fill("feature/e2e-branch");

    await goToRunSkills(runDialog);
    await targetProfileMenu(runDialog, LIFT_AND_SHIFT).click();
    await page
      .getByRole("option", { name: /^OpenJDK 21 on OpenShift/ })
      .click();
    const skills = runSkillsTable(runDialog);
    await expect(skills).toContainText(
      "Target profile: OpenJDK 21 on OpenShift (Java EE Application)"
    );
    const include = skills.getByRole("checkbox", { name: /^Include / }).first();
    const cleared = (await include.getAttribute("aria-label"))!.replace(
      "Include ",
      ""
    );
    await include.uncheck();

    const [name, ...others] = await runAndLand(runDialog);
    expect(others).toEqual([]);
    expect(creates).toHaveLength(1);
    const { spec } = creates[0];
    expect(spec.workflowRef).toBe("java-lift-and-shift");
    expect(spec.targetProfile).toEqual({ id: 12 });
    expect(spec.archetype).toEqual({ id: 1 });
    expect(spec.skills?.exclude).toHaveLength(1);
    expect(await skillNameOf(page, spec.skills!.exclude![0].ref)).toBe(cleared);
    expect((await readPlanRun(page, name)).targetBranch).toBe(
      "feature/e2e-branch"
    );

    await planRunRow(page, name)
      .getByRole("link", { name, exact: true })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `Plan run ${name}`
    );
    const summary = main(page).locator("dl").first();
    await expect(summary.getByRole("link", { name: WORKBENCH })).toBeVisible();
    await expect(summary).toContainText("feature/e2e-branch");
    await page.goBack();
    await expect(planRunRow(page, name)).toBeVisible();
    await page.goBack();
    await waitForInventory(page);
  });

  test("several applications: one plan for all runs each of them on it", async ({
    page,
  }) => {
    await openInventory(page);
    const creates = recordWorkflowRunCreates(page);
    const runDialog = await openBulkRunMigration(page, [
      "Advisor Workbench API",
      "Claims Processing",
    ]);
    await choosePlanForAll(runDialog, LIFT_AND_SHIFT);
    await runAndLand(runDialog);
    expect(Object.values(plansByApplication(creates))).toEqual([
      "java-lift-and-shift",
      "java-lift-and-shift",
    ]);
  });

  test("a plan runs once its agent has a model", async ({ page }) => {
    // The scale world has a plan whose agent has none. Stage 3: before any
    // start.
    await gotoWorld(page, "/migration-plans/cobol-to-java", {
      scenario: "scale",
      stage: 3,
      role: "admin",
    });
    const noModel = "The agent Mainframe Analyzer has no model.";
    await expect(main(page)).toContainText(noModel);
    await main(page).getByRole("link", { name: "Mainframe Analyzer" }).click();
    await runFromActions(page, "Edit");
    await pickTypeahead(page, "gateway-select-toggle", /^GPT-4o /);
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toBeHidden();

    await page.goBack();
    await expect(main(page)).toContainText("GPT-4o");
    await expect(main(page)).not.toContainText(noModel);
    await runFromActions(page, "Run migration plan");
    const runDialog = dialog(page, "Run migration plan");
    await runDialogNext(runDialog).click();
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
    const [name] = await runAndLand(runDialog);
    expect(creates.map(({ spec }) => spec.gateway)).toEqual([undefined]);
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
    await runDialogNext(runDialog).click();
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
    await runDialogNext(runDialog).click();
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
    const runDialog = dialog(page, "Run migration plan");
    await expect(runDialog).toContainText("2 migration plans");
    await runDialogNext(runDialog).click();
    await startRuns(runDialog);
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
