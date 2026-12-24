/**
 * Manage skills on an archetype, a target profile and an application: what
 * is saved shows there and on the skill, and focus stays in place.
 */
import type { Page } from "@playwright/test";

import {
  dialog,
  expect,
  expectHealthy,
  gotoWorld,
  main,
  openRowActions,
  rowByText,
  spaNavigate,
  test,
  toast,
} from "../support";

const MANAGE = "Manage skills";
// No fixture uses this skill.
const NEW_SKILL = "Spring Boot 3 upgrade";

const manageDialog = (page: Page) => dialog(page, MANAGE);
const menuItem = (page: Page) =>
  page.getByRole("menuitem", { name: MANAGE, exact: true });

const pickSkill = async (page: Page, skill: string) => {
  await manageDialog(page).getByRole("combobox", { name: "Skills" }).click();
  await page.getByRole("menuitem", { name: skill }).click();
  // The first Escape closes the menu only.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
};

const removeSkill = (page: Page, skill: string) =>
  manageDialog(page)
    .getByRole("button", { name: `Remove ${skill}` })
    .click();

const save = async (page: Page) => {
  await manageDialog(page).getByRole("button", { name: "Save" }).click();
  await expect(manageDialog(page)).toHaveCount(0);
};

const expectAttachedTo = async (page: Page, name: string) => {
  await spaNavigate(page, "/skills/16?tab=usage");
  await expect(
    main(page)
      .getByRole("region", { name: /^Attached to/ })
      .getByRole("link", { name })
  ).toBeVisible();
};

/** Opens the archetype's drawer and returns its Skills fact. */
const openSkillsFact = async (page: Page, archetype: string) => {
  await rowByText(page, archetype)
    .getByText(archetype, { exact: true })
    .click();
  return page
    .locator("#page-drawer-content .pf-v6-c-description-list__group")
    .filter({
      has: page.getByRole("term").getByText("Skills", { exact: true }),
    });
};

test("a skill added to an archetype shows in its drawer and on the skill", async ({
  page,
  diagnostics,
}) => {
  await gotoWorld(page, "/archetypes");
  await openRowActions(page, "Java EE Application");
  await menuItem(page).click();
  await pickSkill(page, NEW_SKILL);
  await save(page);
  await expect(
    toast(page, "Skills for Java EE Application updated")
  ).toBeVisible();

  const skills = await openSkillsFact(page, "Java EE Application");
  for (const name of ["Platform security baseline", NEW_SKILL])
    await expect(skills.getByRole("link", { name })).toBeVisible();
  await expectAttachedTo(page, "Java EE Application");
  expectHealthy(diagnostics);
});

test("focus returns to Manage skills after the archetype's skills change", async ({
  page,
}) => {
  await gotoWorld(page, "/archetypes");
  const skills = await openSkillsFact(page, "Node.js Service");
  const button = skills.getByRole("button", {
    name: "Manage skills for Node.js Service",
  });
  await button.click();
  await removeSkill(page, "Node.js runtime modernization");
  await save(page);
  await expect(skills.getByRole("definition")).toHaveText(/^None/);
  await expect(button).toBeFocused();

  await page.keyboard.press("Enter");
  await pickSkill(page, NEW_SKILL);
  await save(page);
  await expect(skills.getByRole("link", { name: NEW_SKILL })).toBeVisible();
  await expect(button).toBeFocused();
});

test("a skill added to a target profile shows in its row and on the skill", async ({
  page,
}) => {
  await gotoWorld(page, "/archetypes/1/target-profiles");
  await openRowActions(page, "Quarkus 3.x");
  await menuItem(page).click();
  await pickSkill(page, NEW_SKILL);
  await save(page);
  for (const name of ["Quarkus best practices", NEW_SKILL])
    await expect(
      rowByText(page, "Quarkus 3.x").getByRole("link", { name })
    ).toBeVisible();
  await expectAttachedTo(page, "Quarkus 3.x (Java EE Application)");
});

test("an application's Skills tab and its row action edit the same skills", async ({
  page,
}) => {
  await gotoWorld(page, "/applications/1?tab=skills");
  await main(page)
    .getByRole("button", { name: "Manage skills for Customer Management" })
    .click();
  await removeSkill(page, "Corporate coding standards");
  await pickSkill(page, NEW_SKILL);
  await save(page);
  await expect(main(page).getByRole("link", { name: NEW_SKILL })).toBeVisible();

  await spaNavigate(page, "/applications");
  await openRowActions(page, "Customer Management");
  await menuItem(page).click();
  await expect(
    manageDialog(page).getByRole("button", { name: /^Remove / })
  ).toHaveAccessibleName(`Remove ${NEW_SKILL}`);
});

test("a migrator sees the skills and no Manage skills", async ({ page }) => {
  await gotoWorld(page, "/archetypes", { role: "migrator" });
  const skills = await openSkillsFact(page, "Java EE Application");
  await expect(
    skills.getByRole("link", { name: "Platform security baseline" })
  ).toBeVisible();
  await expect(skills.getByRole("button", { name: /^Manage/ })).toHaveCount(0);

  await spaNavigate(page, "/applications/1?tab=skills");
  await expect(
    main(page).getByRole("link", { name: "Corporate coding standards" }).first()
  ).toBeVisible();
  await expect(
    main(page).getByRole("button", { name: /^Manage skills/ })
  ).toHaveCount(0);
});
