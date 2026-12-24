/**
 * Agents: what the page tests in pages/agentic/agents cannot show, across
 * the real router, toasts and overlays.
 */
import type { Page } from "@playwright/test";

import {
  HUB_AGENTIC_API,
  type HubResource,
  dialog,
  expect,
  expectHealthy,
  field,
  gotoWorld,
  mainHeading,
  nextFrames,
  openRowActions,
  pickMulti,
  pickTypeahead,
  rowByText,
  test,
  toast,
} from "../support";

const openCreate = async (page: Page) => {
  // The scopes to write agents are the admin role's.
  await gotoWorld(page, "/agents", { role: "admin" });
  await page.getByRole("button", { name: "Create agent" }).click();
};

test("create an agent, open it, rename it and find it in the list", async ({
  page,
  diagnostics,
}) => {
  await openCreate(page);
  await field(dialog(page), "Name").fill("QA Agent");
  await pickTypeahead(page, "gateway-select-toggle", /Claude 3.7 Sonnet/);
  await pickMulti(page, "skills-select-toggle", ["Quarkus best practices"]);
  await pickMulti(page, "skill-collections-select-toggle", [
    "Security and compliance",
  ]);
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(toast(page, "Agent created")).toBeVisible();

  await page.getByRole("link", { name: "QA Agent" }).click();
  await expect(mainHeading(page)).toHaveText("QA Agent");
  for (const name of ["Quarkus best practices", "Security and compliance"]) {
    await expect(page.getByRole("link", { name })).toBeVisible();
  }

  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await field(dialog(page), "Name").fill("Suite Runner");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(mainHeading(page)).toHaveText("Suite Runner");
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Agents" })
    .click();
  await expect(rowByText(page, "Suite Runner")).toContainText(
    "Claude 3.7 Sonnet"
  );
  await expect(rowByText(page, "QA Agent")).toHaveCount(0);
  expectHealthy(diagnostics);
});

test("start a test run and open it from its toast", async ({ page }) => {
  await gotoWorld(page, "/agents", { role: "architect" });
  await openRowActions(page, "Test Runner");
  await page.getByRole("menuitem", { name: "Test agent" }).click();
  await pickTypeahead(
    page,
    "agent-test-application-select",
    "Customer Management"
  );
  await field(dialog(page), "Task").fill("Run the unit tests");
  await dialog(page).getByRole("button", { name: "Start test run" }).click();
  await expect(toast(page, /Test run .+ queued$/)).toBeVisible();
  await page.getByRole("link", { name: "View test run" }).click();
  await expect(page).toHaveURL(/\/agents\/4\/test-runs\/[^/]+$/);
  await expect(mainHeading(page)).toHaveText(/^Test run 4-test-/);
  await expect(page.getByText("Run the unit tests")).toBeVisible();
});

test("mark a parameter required and give it a value in a test run", async ({
  page,
}) => {
  await gotoWorld(page, "/agents", { role: "admin" });
  await openRowActions(page, "Test Runner");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Add parameter" }).click();
  await field(dialog(page), "Parameter name").fill("target_version");
  await dialog(page).getByRole("checkbox", { name: "Required" }).check();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(toast(page, "Agent updated")).toBeVisible();

  await openRowActions(page, "Test Runner");
  await page.getByRole("menuitem", { name: "Test agent" }).click();
  await pickTypeahead(
    page,
    "agent-test-application-select",
    "Customer Management"
  );
  await field(dialog(page), "Task").fill("Run the unit tests");
  const start = dialog(page).getByRole("button", { name: "Start test run" });
  await expect(start).toBeDisabled();
  await field(dialog(page), "target_version").fill("21");
  const posted = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname === `${HUB_AGENTIC_API}/agentruns`
  );
  await start.click();
  const { spec } = (await posted).postDataJSON() as HubResource;
  expect(spec.params).toEqual([{ name: "target_version", value: "21" }]);
});

test("Escape in an open select closes only the select, not the form", async ({
  page,
}) => {
  await openCreate(page);
  await field(dialog(page), "Name").fill("Unsaved work");
  const skills = page.locator("#skills-select-toggle-input");
  await skills.click();
  // The pick moves the focus into the menu.
  await page.getByRole("menuitem", { name: "Quarkus best practices" }).click();
  await page.keyboard.press("Escape");
  await expect(skills).toHaveAttribute("aria-expanded", "false");
  // The dialog would close a frame later.
  await nextFrames(page);
  await expect(field(dialog(page), "Name")).toHaveValue("Unsaved work");
});
