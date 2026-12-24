/** Layout a user would notice, at common desktop widths. */
import type { Locator, Page } from "@playwright/test";

import {
  dataRows,
  expect,
  goToRunApplications,
  gotoWorld,
  hubRequest,
  hubRoutesOnly,
  main,
  mainHeading,
  rowByText,
  runDialogNext,
  runDialogTable,
  spaNavigate,
  test,
  waitForInventory,
} from "../support";

test.use({ viewport: { width: 1280, height: 900 } });

/** The table headers cut short by their column. */
const truncatedHeaders = (page: Page) =>
  page
    .locator("thead th, thead .pf-v6-c-table__text")
    .evaluateAll((cells) =>
      cells
        .filter((cell) => cell.scrollWidth > cell.clientWidth)
        .map((cell) => cell.textContent)
    );

for (const path of ["/migration-plans", "/plan-runs"]) {
  test(`${path}: the headers show whole and the table fits the page`, async ({
    page,
  }) => {
    await gotoWorld(page, path);
    await expect(
      dataRows(page).first().getByRole("link").first()
    ).toBeVisible();
    await expect.poll(() => truncatedHeaders(page)).toEqual([]);
    const table = (await main(page).getByRole("grid").boundingBox())!;
    expect(table.x + table.width).toBeLessThanOrEqual(1280);
  });
}

test("an agentic list's title sits where the app's other lists have it", async ({
  page,
}) => {
  const titleTop = async (path: string, title: string) => {
    await gotoWorld(page, path);
    await expect(mainHeading(page)).toHaveText(title);
    return (await mainHeading(page).boundingBox())!.y;
  };
  const expected = await titleTop("/archetypes", "Archetypes");
  expect(await titleTop("/plan-runs", "Plan runs")).toBe(expected);
});

test("a run's name keeps its room next to a long status", async ({ page }) => {
  test.skip(hubRoutesOnly, "no run there needs an approval");
  await gotoWorld(page, "/plan-runs");
  const name = rowByText(page, /needs approval/)
    .first()
    .getByRole("link")
    .first();
  const lines = () =>
    name.evaluate((link) =>
      Math.round(
        link.getBoundingClientRect().height /
          parseFloat(getComputedStyle(link).lineHeight)
      )
    );
  await expect.poll(lines).toBeLessThanOrEqual(2);
});

test.describe("at 1440 px", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const overflow = (dialog: Locator) =>
    dialog
      .locator(".pf-v6-c-wizard__main")
      .evaluate((body) => body.scrollHeight - body.clientHeight);

  test("the run dialog shows ten applications without scrolling", async ({
    page,
  }) => {
    await gotoWorld(page, "/archetypes", { scenario: "scale", stage: 3 });
    // An application whose name and archetype are too long for their columns.
    const { body } = await hubRequest<object[]>(page, "GET", "/applications");
    const longName = `Account administration ${"and more ".repeat(12)}`.trim();
    await hubRequest(page, "POST", "/applications", {
      ...body[0],
      name: longName,
      archetypes: [{ id: 990, name: longName }],
    });
    await spaNavigate(page, "/applications");
    await waitForInventory(page);
    await main(page).getByRole("button", { name: "Selection options" }).click();
    await page.getByRole("menuitem", { name: /^Select all/ }).click();
    await page.getByRole("button", { name: "Application actions" }).click();
    await page.getByRole("menuitem", { name: "Run migration plan" }).click();
    const dialog = page.getByRole("dialog", { name: "Run migration plan" });
    await expect.poll(() => overflow(dialog)).toBeLessThanOrEqual(0);
    await goToRunApplications(dialog);
    await expect(runDialogTable(dialog).locator("tbody tr")).toHaveCount(10);
    await expect(
      runDialogTable(dialog).getByText(longName).first()
    ).toBeVisible();
    // Of the names only the cut one is a tab stop, for its tooltip.
    await expect(
      runDialogTable(dialog).locator(
        'td[data-label="Application"] [tabindex="0"]'
      )
    ).toHaveCount(1);
    await expect.poll(() => overflow(dialog)).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1440, height: 780 });
    await expect.poll(() => overflow(dialog)).toBeLessThanOrEqual(0);
    await dialog.getByRole("button", { name: "Archetype" }).click();
    await page
      .getByRole("checkbox", { name: "Legacy Java Application" })
      .check();
    await page.keyboard.press("Escape");
    await expect.poll(() => overflow(dialog)).toBeLessThanOrEqual(0);
  });

  test("so does the run dialog of a plan's page", async ({ page }) => {
    await gotoWorld(page, "/migration-plans/java-ee-to-quarkus", {
      scenario: "scale",
      stage: 3,
    });
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Run migration plan" }).click();
    const dialog = page.getByRole("dialog", { name: "Run migration plan" });
    const fits = async () => {
      for (const height of [900, 780]) {
        await page.setViewportSize({ width: 1440, height });
        await expect.poll(() => overflow(dialog)).toBeLessThanOrEqual(0);
      }
    };
    await expect(
      dialog.getByRole("textbox", { name: /Target branch/ })
    ).toBeVisible();
    await fits();
    await runDialogNext(dialog).click();
    await expect(runDialogTable(dialog).locator("tbody tr")).toHaveCount(10);
    await fits();
  });
});
