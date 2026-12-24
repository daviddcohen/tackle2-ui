import { type Locator, type Page, expect } from "@playwright/test";

import { type WorldOptions, gotoWorld } from "./mock-world";
import { dialog, main } from "./ui";

/** The skill page's Usage tab, its dialogs and the Edit skill form. */

/** Opens the Usage tab of a skill (default world: `scaleWide`). */
export const openSkillUsage = async (
  page: Page,
  skillId: string,
  world: WorldOptions = {}
) => {
  await gotoWorld(page, `/skills/${skillId}?tab=usage`, {
    scenario: "scaleWide",
    ...world,
  });
  await expect(
    page.getByRole("tab", { name: "Usage", selected: true })
  ).toBeVisible();
};

/** A section heading, with its count: "Attached to (5)". */
export const usageHeading = (page: Page, name: string) =>
  main(page).getByRole("heading", { level: 2, name, exact: true });

/** One term of "Attached to" with its value: "Agents", "Archetypes", ... */
export const attachedToFact = (page: Page, term: string) =>
  main(page)
    .getByRole("region", { name: /^Attached to/ })
    .locator(".pf-v6-c-description-list__group")
    .filter({ has: page.getByText(term, { exact: true }) });

/** The rows of one plan, in the page's table or the dialog's. */
export const planRowGroup = (scope: Locator, plan: string) =>
  scope.locator("tbody").filter({
    has: scope.page().getByRole("link", { name: plan, exact: true }),
  });

export const usedInPlansTable = (page: Page) =>
  main(page).getByRole("grid", { name: "Used in migration plans" });

/** Opens the dialog behind a "View all" or application count button. */
export const openUsageDialog = async (
  page: Page,
  button: Locator,
  title: string
) => {
  await button.click();
  const opened = dialog(page, title);
  await expect(opened).toBeVisible();
  return opened;
};

/** The range the dialog's pagination shows: "1 - 10 of 39". */
export const expectDialogRange = (usageDialog: Locator, range: string) =>
  expect(
    usageDialog.getByRole("button", { name: range, exact: true }).last()
  ).toBeVisible();

export const searchDialog = async (usageDialog: Locator, text: string) => {
  const search = usageDialog.getByPlaceholder("Filter by name");
  await search.fill(text);
  await search.press("Enter");
};

/** Opens Edit skill from the skill page's Actions menu. */
export const editSkill = async (page: Page) => {
  await main(page)
    .getByRole("button", { name: "Actions", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const form = dialog(page, "Edit skill");
  await expect(form).toBeVisible();
  return form;
};

/** A picker of the skill form by its label: "Agents", "Applications", ... */
export const skillPicker = (form: Locator, label: string) =>
  form.getByRole("combobox", { name: label, exact: true });
