import type { Locator, Page } from "@playwright/test";

import {
  dialog,
  expect,
  gotoWorld,
  main,
  mainHeading,
  pickMenuOption,
  rowActions,
  rowByText,
  test,
} from "../support";

const next = (wizard: Locator) =>
  wizard.getByRole("button", { name: "Next", exact: true });

/** Opens the wizard for a new plan and names the plan. */
const openCreate = async (page: Page, name: string) => {
  await gotoWorld(page, "/migration-plans", { scenario: "configured" });
  await page.getByRole("button", { name: "Create migration plan" }).click();
  const wizard = dialog(page, "Create migration plan");
  await wizard.getByRole("textbox", { name: /^Name/ }).fill(name);
  return wizard;
};

const skillsTable = (scope: Locator) =>
  scope.getByRole("grid", { name: "Skills by stage", exact: true });

const skillRows = (scope: Locator, skill: string) =>
  skillsTable(scope).getByRole("row").filter({ hasText: skill });

test.describe("Plan wizard", () => {
  test("creates a plan for a target profile, without one of its skills, and shows it on its page", async ({
    page,
  }) => {
    const name = "Legacy Java containers";
    const profile = "Java 8 on OpenShift (Legacy Java Application)";
    const wizard = await openCreate(page, name);
    await wizard.getByRole("combobox", { name: "Target profiles" }).click();
    await page
      .getByRole("menuitem", { name: profile })
      .getByRole("checkbox")
      .check();
    // The open menu takes the first Escape, so the wizard stays open.
    await page.keyboard.press("Escape");
    await next(wizard).click();

    await wizard.getByRole("textbox", { name: "Stage name" }).fill("Propose");
    await wizard.getByRole("button", { name: /^Agent/ }).click();
    await pickMenuOption(page, "Migration Proposal Agent");
    await wizard
      .getByRole("button", { name: "Details of Stage 1: Propose" })
      .click();
    await wizard.getByRole("button", { name: "Add stage" }).click();
    await wizard.getByRole("textbox", { name: "Stage name" }).fill("Validate");
    await wizard.getByRole("button", { name: /^Agent/ }).click();
    await pickMenuOption(page, "Build Validator");
    await next(wizard).click();

    // The agent of a stage gives this skill, and so does the archetype.
    await expect(skillRows(wizard, "Build validation standards")).toHaveCount(
      2
    );
    await wizard
      .getByRole("checkbox", {
        name: "Include API compatibility checklist in stage 1",
      })
      .uncheck();
    await next(wizard).click();

    await expect(
      wizard.getByRole("list", { name: "Uses Java lift and shift" })
    ).toContainText(profile);
    await expect(wizard).toContainText("API compatibility checklist (stage 1)");
    await wizard.getByRole("button", { name: "Create", exact: true }).click();
    await expect(wizard).toBeHidden();

    await main(page).getByRole("link", { name }).click();
    await expect(mainHeading(page)).toHaveText(name);
    await expect(main(page)).toContainText(profile);
    await main(page).getByRole("tab", { name: "Skills" }).click();
    await expect(
      skillRows(main(page), "API compatibility checklist")
    ).toContainText("Excluded");
  });

  for (const from of ["list", "page"] as const) {
    test(`an edit from the plans ${from} takes a target profile away, and returns focus to where it opened`, async ({
      page,
    }) => {
      const isList = from === "list";
      await gotoWorld(
        page,
        `/migration-plans${isList ? "" : "/java-ee-to-quarkus"}`
      );
      const plan = isList ? rowByText(page, "Java EE to Quarkus") : main(page);
      const opener = isList
        ? rowActions(plan)
        : plan.getByRole("button", { name: "Actions", exact: true });
      await expect(plan).toContainText("Quarkus 3.x");
      await opener.click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      const wizard = dialog(page);
      await wizard
        .getByRole("button", { name: /^Remove Quarkus 3.x / })
        .click();
      await wizard.getByRole("button", { name: "Review", exact: true }).click();
      await wizard.getByRole("button", { name: "Save" }).click();
      await expect(wizard).toHaveCount(0);
      await expect(opener).toBeFocused();
      await expect(plan).toContainText("Not assigned");
    });
  }

  test("the agent menu is not clipped by its stage card", async ({ page }) => {
    const wizard = await openCreate(page, "Menu");
    await next(wizard).click();
    await wizard.getByRole("button", { name: /^Agent/ }).click();
    await expect(
      page.getByRole("option", { name: /^Code Migrator/ })
    ).toBeInViewport({ ratio: 1 });
    // The card hides what overflows it, so the menu is outside of it.
    await expect(wizard.locator(".pf-v6-c-card .pf-v6-c-menu")).toHaveCount(0);
  });
});
