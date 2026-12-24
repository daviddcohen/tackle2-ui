import type { Locator, Page } from "@playwright/test";

import {
  chooseRowPlan,
  dialog,
  expect,
  goToRunSkills,
  gotoWorld,
  main,
  openRowActions,
  pickMulti,
  spaNavigate,
  test,
  toast,
} from "../support";

/*
 * A skill attached on one page shows on the plans and runs it reaches. Each
 * test opens a page that lists the skills first: later it must show the new
 * one, so the write refreshed it. The mock Hub lives in the page, so the tests
 * move inside the app and never load it again.
 */

const PLAN = "Legacy Java runtime modernization";
const PLAN_SKILLS =
  "/migration-plans/legacy-java-runtime-modernization?tab=skills";
const ARCHETYPE = "Legacy Java Application";
const APPLICATION = "Branch Operations";
// Nothing that reaches the plan or the application has this skill.
const SKILL = "Spring Boot 3 upgrade";

/** The rows of the skill in Skills by stage: one per stage that has it. */
const skillRows = (scope: Locator) =>
  scope
    .getByRole("grid", { name: /^Skills by stage/ })
    .getByRole("row")
    .filter({ hasText: SKILL });

const openPlanWithoutSkill = async (page: Page, role?: "admin") => {
  await gotoWorld(page, PLAN_SKILLS, { role });
  await expect(
    main(page).getByRole("grid", { name: "Skills by stage" })
  ).toBeVisible();
  await expect(skillRows(main(page))).toHaveCount(0);
};

/** Attaches the skill in the open Manage skills dialog. */
const attachSkill = async (page: Page, owner: string) => {
  const manage = dialog(page, `Manage skills for ${owner}`);
  await page.locator("#manage-skills-select-input").click();
  const menu = page.locator("#manage-skills-select-listbox");
  await menu.getByText(SKILL, { exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await manage.getByRole("button", { name: "Save" }).click();
  await expect(toast(page, `Skills for ${owner} updated`)).toBeVisible();
};

test.describe("Skills attached elsewhere", () => {
  test("an archetype's skill reaches every stage of the plan its target profile uses", async ({
    page,
  }) => {
    await openPlanWithoutSkill(page);
    await spaNavigate(page, "/archetypes");
    await openRowActions(page, ARCHETYPE);
    await page.getByRole("menuitem", { name: "Manage skills" }).click();
    await attachSkill(page, ARCHETYPE);

    await spaNavigate(page, PLAN_SKILLS);
    await expect(skillRows(main(page))).toHaveCount(1);
    await expect(skillRows(main(page))).toContainText(
      `Archetype: ${ARCHETYPE}`
    );
  });

  test("a skill added to a collection reaches the plan whose agent uses the collection", async ({
    page,
  }) => {
    await openPlanWithoutSkill(page, "admin");
    await spaNavigate(page, "/skills/collections/1");
    await main(page)
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    await pickMulti(page, "skill-collection-skills-select", [SKILL]);
    // The open menu covers the footer until something else is clicked.
    await dialog(page).getByRole("heading").first().click();
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(toast(page, "Skill collection updated")).toBeVisible();

    await spaNavigate(page, PLAN_SKILLS);
    await expect(skillRows(main(page))).toHaveCount(1);
    await expect(skillRows(main(page))).toContainText(
      "Collection: Java modernization foundation"
    );
  });

  test("an application's skill reaches its next run", async ({ page }) => {
    await gotoWorld(page, "/applications/13?tab=skills");
    const skills = main(page).getByRole("region", { name: /^Skills/ });
    await skills
      .getByRole("button", { name: `Manage skills for ${APPLICATION}` })
      .click();
    await attachSkill(page, APPLICATION);
    await expect(skills.getByRole("link", { name: SKILL })).toBeVisible();

    await page.getByRole("tab", { name: "Migration", exact: true }).click();
    await main(page)
      .getByRole("button", { name: "Run migration plan", exact: true })
      .first()
      .click();
    const runDialog = dialog(page, "Run migration plan");
    await chooseRowPlan(runDialog, APPLICATION, PLAN);
    await goToRunSkills(runDialog);
    await expect(skillRows(runDialog)).toHaveCount(1);
    await expect(skillRows(runDialog)).toContainText(
      `Application: ${APPLICATION}`
    );
  });
});
