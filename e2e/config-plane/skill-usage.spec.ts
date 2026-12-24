/**
 * The skill page's Usage tab in the largest world (`scaleWide`), on a
 * desktop and on a phone.
 */
import type { Locator } from "@playwright/test";

import {
  attachedToFact,
  editSkill,
  expect,
  expectDialogRange,
  expectHealthy,
  main,
  openSkillUsage,
  openUsageDialog,
  planRowGroup,
  searchDialog,
  test,
  usageHeading,
  usedInPlansTable,
} from "../support";

const CHECKLIST_ID = "13"; // API compatibility checklist
const STANDARDS_ID = "109"; // Organization coding standards

/** How far the element's content runs past its width. */
const overflowOf = (element: Locator) =>
  element.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth);

const heightOf = async (element: Locator) =>
  Math.round((await element.boundingBox())?.height ?? 0);

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`Skill usage at ${viewport.width} px`, () => {
    test.use({ viewport });
    // Tables stack below PatternFly's md breakpoint.
    const isStacked = viewport.width < 768;

    test("shows what has the skill, and names the plan in each stacked row", async ({
      page,
      diagnostics,
    }) => {
      await openSkillUsage(page, CHECKLIST_ID);
      await expect(usageHeading(page, "Attached to (5)")).toBeVisible();
      await expect(
        attachedToFact(page, "Target profiles").getByRole("link")
      ).toHaveText(["Quarkus 3.x (Spring Boot Application)"]);
      await expect(
        usageHeading(page, "Used in migration plans (7)")
      ).toBeVisible();

      const stages = planRowGroup(
        usedInPlansTable(page),
        ".NET lift and shift"
      ).getByRole("row");
      await expect(stages).toHaveCount(2);
      await expect(
        stages.last().locator('[data-label="Migration plan"]')
      ).toBeVisible({ visible: isStacked });
      expectHealthy(diagnostics);
    });

    test("the plans dialog pages and searches at one height", async ({
      page,
    }) => {
      await openSkillUsage(page, STANDARDS_ID);
      const plans = await openUsageDialog(
        page,
        main(page).getByRole("button", { name: "View all 163" }),
        "Migration plans"
      );
      await expectDialogRange(plans, "1 - 10 of 163");
      const height = await heightOf(plans);
      await plans
        .getByRole("button", { name: "Go to next page" })
        .last()
        .click();
      await expectDialogRange(plans, "11 - 20 of 163");
      await searchDialog(plans, "Ledger: Django 2 to Kubernetes");
      await expectDialogRange(plans, "1 - 1 of 1");
      await searchDialog(plans, "no such plan");
      await expect(
        plans.getByRole("heading", { name: "No results found" })
      ).toBeVisible();
      expect(await heightOf(plans)).toBe(height);
    });

    if (isStacked)
      test("nothing scrolls sideways", async ({ page }) => {
        await openSkillUsage(page, STANDARDS_ID, { role: "admin" });
        await expect(
          usageHeading(page, "Used in migration plans (163)")
        ).toBeVisible();
        for (const element of [page.locator("html"), main(page)])
          expect(await overflowOf(element)).toBeLessThanOrEqual(0);

        const plans = await openUsageDialog(
          page,
          main(page).getByRole("button", { name: "View all 163" }),
          "Migration plans"
        );
        await expectDialogRange(plans, "1 - 10 of 163");
        const body = ".pf-v6-c-modal-box__body";
        expect(await overflowOf(plans.locator(body))).toBeLessThanOrEqual(0);
        await plans.getByRole("button", { name: "Close" }).last().click();

        const form = await editSkill(page);
        await expect(
          form.getByRole("combobox", { name: "Applications" })
        ).toBeVisible();
        expect(await overflowOf(form.locator(body))).toBeLessThanOrEqual(0);
      });
  });
}
