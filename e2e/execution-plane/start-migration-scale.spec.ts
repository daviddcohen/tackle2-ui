/** The Run migration plan dialog with a whole inventory, and in a low window. */
import type { Page } from "@playwright/test";

import {
  APPLICATION_LABEL,
  START_LABEL,
  chooseRowPlan,
  chooseTickedPlan,
  dialog,
  expect,
  goToRunApplications,
  goToRunReview,
  gotoWorld,
  main,
  planRunRows,
  readPlans,
  recordWorkflowRunCreates,
  runDialogNext,
  runDialogTable,
  runReviewTable,
  startRuns,
  targetProfileMenu,
  test,
  tickedPlanMenu,
  waitForInventory,
} from "../support";

const LIFT_AND_SHIFT = "Java lift and shift";

/** Opens the dialog with every application and ticks each that can run. */
const openWithEveryApplication = async (page: Page) => {
  // The scale world before any start.
  await gotoWorld(page, "/applications", { scenario: "scale", stage: 3 });
  await waitForInventory(page);
  const selectAll = page.getByRole("menuitem", { name: /^Select all/ });
  await main(page).getByRole("button", { name: "Selection options" }).click();
  await selectAll.click();
  await page.getByRole("button", { name: "Application actions" }).click();
  await page.getByRole("menuitem", { name: "Run migration plan" }).click();
  const runDialog = dialog(page, "Run migration plan");
  await goToRunApplications(runDialog);
  await runDialog.getByRole("button", { name: "Selection options" }).click();
  await selectAll.click();
  return runDialog;
};

test.describe("Start migration at scale", () => {
  test("starts one run for every application that can run, on the plan shown in Review", async ({
    page,
  }) => {
    test.slow();
    const runDialog = await openWithEveryApplication(page);
    const creates = recordWorkflowRunCreates(page);
    const plans = await readPlans(page);
    // One plan after another until no ticked row is without one.
    const chooser = tickedPlanMenu(runDialog);
    await chooseTickedPlan(runDialog, LIFT_AND_SHIFT);
    for (let choices = 0; choices < plans.length; choices++) {
      if (await chooser.isDisabled()) break;
      await chooser.click();
      await page.getByRole("option").first().click();
    }
    await expect(chooser).toBeDisabled();

    await goToRunReview(runDialog);
    const reviewed = await runReviewTable(runDialog)
      .locator("tbody tr")
      .filter({ has: page.locator("button[aria-expanded]") })
      .evaluateAll((rows) =>
        rows.map((row) =>
          [...row.querySelectorAll("td")]
            .slice(1, 3)
            .map((cell) => cell.textContent)
        )
      );

    // One request per run, answered outside the page's clock: real time.
    const startId = await startRuns(runDialog, { timeout: 60_000 });
    expect(creates.length).toBeGreaterThan(100);
    expect(
      new Set(
        creates.map(({ metadata }) => metadata.labels?.[APPLICATION_LABEL])
      ).size
    ).toBe(creates.length);
    const countByPlan: Record<string, number> = {};
    for (const { metadata, spec } of creates) {
      expect(metadata.labels?.[START_LABEL]).toBe(startId);
      const plan = plans.find(({ id }) => id === spec.workflowRef)!.name;
      countByPlan[plan] = (countByPlan[plan] ?? 0) + 1;
    }
    expect(
      Object.fromEntries(reviewed.map(([plan, count]) => [plan, Number(count)]))
    ).toEqual(countByPlan);
    await expect(planRunRows(page)).toHaveCount(10);
  });

  test("five plans fit on the Skills step without scrolling", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 780 });
    const runDialog = await openWithEveryApplication(page);
    // The Node.js applications have their plan already.
    for (const [application, plan] of [
      ["Case Manager", "Java EE to Quarkus"],
      ["Gateway", LIFT_AND_SHIFT],
      ["Portal", ".NET Framework to .NET 8"],
      ["Scheduler", "Legacy Java runtime modernization"],
    ])
      await chooseRowPlan(runDialog, `Account Statements ${application}`, plan);
    await runDialogNext(runDialog).click();
    await dialog(page, /have no plan assigned$/)
      .getByRole("button", { name: /^Continue with/ })
      .click();
    await expect(
      runDialog.getByRole("button", { name: /applications?, \d+ skills?$/ })
    ).toHaveCount(5);
    expect(
      await runDialog
        .locator(".pf-v6-c-wizard__main")
        .evaluate((body) => body.scrollHeight - body.clientHeight)
    ).toBeLessThanOrEqual(0);
  });

  test("giving an application on the first page a plan leaves the second page as it was", async ({
    page,
  }) => {
    const runDialog = await openWithEveryApplication(page);
    const names = runDialogTable(runDialog).locator(
      'td[data-label="Application"]'
    );
    const goTo = (which: "next" | "previous") =>
      runDialog.getByRole("button", { name: `Go to ${which} page` }).click();
    await goTo("next");
    const second = await names.allTextContents();
    await goTo("previous");
    await chooseRowPlan(
      runDialog,
      "Account Statements Case Manager",
      LIFT_AND_SHIFT
    );
    await goTo("next");
    await expect(names).toHaveText(second);
  });

  test("a filter shows its rows from the first page", async ({ page }) => {
    const runDialog = await openWithEveryApplication(page);
    await runDialog.getByRole("button", { name: "Go to next page" }).click();
    const range = runDialog
      .locator(".pf-v6-c-pagination")
      .first()
      .getByRole("button", { name: / of / });
    await expect(range).toHaveText(/^11 - 20 of /);
    await runDialog.getByRole("button", { name: "Archetype" }).click();
    await page
      .getByRole("checkbox", { name: "Legacy Java Application" })
      .check();
    await expect(range).toHaveText(/^1 - 10 of /);
  });

  test("with 100 rows on a page the toolbar stays in view and covers no focused row", async ({
    page,
  }) => {
    const runDialog = await openWithEveryApplication(page);
    await runDialog
      .locator(".pf-v6-c-pagination")
      .first()
      .getByRole("button", { name: / of / })
      .click();
    await page.getByRole("menuitem", { name: "100 per page" }).click();
    const rowMenus = runDialogTable(runDialog).getByRole("button", {
      name: /^Migration plan for /,
    });
    await expect(rowMenus).toHaveCount(100);
    await rowMenus.nth(40).focus();
    await expect(tickedPlanMenu(runDialog)).toBeInViewport({ ratio: 1 });

    const toolbar = runDialog.locator(".pf-v6-c-toolbar");
    const bottom = await toolbar.evaluate(
      (element) => element.getBoundingClientRect().bottom
    );
    for (let presses = 0; presses < 30; presses++) {
      await page.keyboard.press("Shift+Tab");
      const top = await page.evaluate(
        () => document.activeElement!.getBoundingClientRect().top
      );
      expect(top).toBeGreaterThanOrEqual(bottom);
    }
  });

  test("in a low window the last option of each plan and target profile list is in view", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 480 });
    const runDialog = await openWithEveryApplication(page);
    // The arrow keys go from the first option to the last. Nothing scrolls
    // to what is below the window.
    const expectEndInView = async () => {
      const options = page.getByRole("option");
      await expect(options.first()).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await expect(options.last()).toBeFocused();
      await expect(options.last()).toBeInViewport({ ratio: 1 });
    };

    // The first step's menu leaves the focus on its toggle.
    await runDialog.getByRole("button", { name: "Back" }).click();
    await runDialog
      .getByRole("button", { name: /^Assign one plan to all applications/ })
      .click();
    const lastPlan = page.getByRole("option").last();
    await lastPlan.scrollIntoViewIfNeeded();
    await expect(lastPlan).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await runDialogNext(runDialog).click();

    await tickedPlanMenu(runDialog).click();
    await expectEndInView();
    await page.getByRole("option", { name: "Show all plans" }).click();
    await expectEndInView();
    await page.keyboard.press("Escape");

    await runDialog
      .getByRole("button", { name: /^Migration plan for / })
      .first()
      .click();
    await page.getByRole("option", { name: "Show all plans" }).click();
    await expectEndInView();
    await page.keyboard.press("Escape");

    // Others are left without a plan: Next asks first.
    await chooseTickedPlan(runDialog, LIFT_AND_SHIFT);
    await runDialogNext(runDialog).click();
    await dialog(page, /have no plan assigned$/)
      .getByRole("button", { name: /^Continue with/ })
      .click();
    await targetProfileMenu(runDialog, LIFT_AND_SHIFT).click();
    await expectEndInView();
  });
});
