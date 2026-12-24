/**
 * Administration > Models: what the page tests in pages/agentic/models
 * cannot show, across pages, polling and keyboard focus.
 */
import {
  dialog,
  expect,
  expectHealthy,
  expectWithinClock,
  field,
  gotoWorld,
  openRowActions,
  pickTypeahead,
  rowActions,
  rowByText,
  spaNavigate,
  test,
  toast,
} from "../support";

test("a new model turns from Pending to Verified without a reload", async ({
  page,
  diagnostics,
}) => {
  // Time flows as usual; the test moves it on to see the list poll.
  await page.clock.install();
  await gotoWorld(page, "/models", { role: "admin" });
  await page.getByRole("button", { name: "Create model" }).click();
  await field(dialog(page), "Name").fill("QA Model");
  await pickTypeahead(page, "model-provider-select", /Anthropic Production/);
  await pickTypeahead(page, "model-id-select", "Claude Sonnet 4.6");
  await dialog(page)
    .getByRole("button", { name: "Create", exact: true })
    .click();
  await expect(toast(page, "Model created")).toBeVisible();
  const row = rowByText(page, "QA Model");
  await expect(row).toContainText("claude-sonnet-4-6");
  await expect(row).toContainText("Pending");
  await expectWithinClock(page, async () =>
    expect(await row.textContent()).toContain("Verified")
  );
  expectHealthy(diagnostics);
});

test("a renamed model shows its new name on its agents", async ({ page }) => {
  await gotoWorld(page, "/models", { role: "admin" });
  await openRowActions(page, "GPT-4o");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await field(dialog(page), "Name").fill("GPT-4o Corp");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(toast(page, "Model updated")).toBeVisible();
  // A rename does not verify the model again.
  await expect(rowByText(page, "GPT-4o Corp")).toContainText("Verified");
  await spaNavigate(page, "/agents");
  await expect(rowByText(page, "Build Validator")).toContainText("GPT-4o Corp");
});

test("a long name wraps and the table stays inside the page", async ({
  page,
}) => {
  await gotoWorld(page, "/models", { role: "admin" });
  await openRowActions(page, "GPT-4o");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const name = `QA ${"enterprise billing ".repeat(6)}`.trim();
  await field(dialog(page), "Name").fill(name);
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(rowByText(page, name)).toBeVisible();
  const overflow = () =>
    page
      .getByRole("grid", { name: "Models" })
      .evaluate(
        (table) =>
          table.getBoundingClientRect().right -
          table.parentElement!.getBoundingClientRect().right
      );
  await expect.poll(overflow).toBeLessThanOrEqual(1);
});

test("a disabled action says why, by keyboard and by mouse", async ({
  page,
}) => {
  await gotoWorld(page, "/models", { role: "admin" });
  const reason = page
    .getByRole("tooltip")
    .filter({ hasText: "Already the default model." });
  const kebab = rowActions(rowByText(page, "Claude 3.7 Sonnet"));
  await kebab.focus();
  await page.keyboard.press("Enter");
  await expect(kebab).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const setDefault = page.getByRole("menuitem", { name: "Set as default" });
  await expect(setDefault).toBeFocused();
  await expect(reason).toBeVisible();

  await page.keyboard.press("ArrowUp");
  await expect(reason).toHaveCount(0);
  await setDefault.hover();
  await expect(reason).toBeVisible();
});
