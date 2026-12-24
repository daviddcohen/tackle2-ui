/** Skills: create, attach, detach, rename and test one, across the pages. */
import type { Page } from "@playwright/test";

import {
  dialog,
  expect,
  expectHealthy,
  field,
  filterByName,
  gotoWorld,
  main,
  openRowActions,
  pickMulti,
  pickTypeahead,
  rowByText,
  spaNavigate,
  test,
  toast,
} from "../support";

const openAction = async (page: Page, action: string) => {
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
};

const attachedTo = (page: Page) =>
  main(page).getByRole("region", { name: /^Attached to/ });

test("a skill created from a file opens on its Usage tab, attached to the picks", async ({
  page,
  diagnostics,
}) => {
  await gotoWorld(page, "/skills", { role: "admin" });
  await page.getByRole("button", { name: "Create skill" }).click();
  const chooser = page.waitForEvent("filechooser");
  await dialog(page).getByRole("button", { name: "Upload" }).click();
  await (
    await chooser
  ).setFiles({
    name: "SKILL.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "---\nname: logging-conventions\ndescription: How to log.\n---\nUse JSON."
    ),
  });
  await expect(field(dialog(page), "Name")).toHaveValue("logging-conventions");
  await pickMulti(page, "skill-agents", ["Test Runner"]);
  await pickMulti(page, "skill-archetypes", ["Java EE Application"]);
  await dialog(page)
    .getByRole("button", { name: "Create", exact: true })
    .click();

  await expect(toast(page, "Skill created")).toBeVisible();
  await expect(page).toHaveURL(/\/skills\/logging-conventions\?tab=usage$/);
  for (const name of ["Test Runner", "Java EE Application"])
    await expect(
      attachedTo(page).getByRole("link", { name, exact: true })
    ).toBeVisible();
  expectHealthy(diagnostics);
});

test("a skill detached in Edit is gone from the archetype's Manage skills", async ({
  page,
  diagnostics,
}) => {
  await gotoWorld(page, "/skills/8?tab=usage", { role: "admin" });
  const archetype = attachedTo(page).getByRole("link", {
    name: "Legacy Java Application",
    exact: true,
  });
  await expect(archetype).toBeVisible();
  await openAction(page, "Edit");
  await dialog(page)
    .getByRole("button", { name: "Remove Legacy Java Application" })
    .click();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(toast(page, "Skill updated")).toBeVisible();
  await expect(archetype).toHaveCount(0);

  await spaNavigate(page, "/archetypes");
  await openRowActions(page, "Legacy Java Application");
  await page.getByRole("menuitem", { name: "Manage skills" }).click();
  const manage = dialog(page, "Manage skills");
  await expect(
    manage.getByRole("button", { name: "Remove Build validation standards" })
  ).toBeVisible();
  await expect(
    manage.getByRole("button", { name: "Remove Containerization standards" })
  ).toHaveCount(0);
  expectHealthy(diagnostics);
});

test("a renamed skill stays on its agent", async ({ page }) => {
  await gotoWorld(page, "/skills", { role: "admin" });
  await filterByName(page, "Platform security baseline");
  await openRowActions(page, "Platform security baseline");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await field(dialog(page), "Name").fill("Platform security RENAMED");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(toast(page, "Skill updated")).toBeVisible();

  // Saving another change of the agent must not drop the renamed skill.
  await spaNavigate(page, "/agents");
  const skills = rowByText(page, "Security Review Agent").getByText(
    "2 skills, 1 collection"
  );
  await expect(skills).toBeVisible();
  await openRowActions(page, "Security Review Agent");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await dialog(page).locator("#agent-description").fill("Unrelated change");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(toast(page, "Agent updated")).toBeVisible();
  await expect(skills).toBeVisible();
});

test("a collection made from an image lists its skills, and Edit changes how agents use them", async ({
  page,
  diagnostics,
}) => {
  await gotoWorld(page, "/skills?tab=collections", { role: "admin" });
  await page.getByRole("button", { name: "Create skill collection" }).click();
  await field(dialog(page), "Name").fill("Quarkus bundle");
  await dialog(page).getByRole("button", { name: "OCI image" }).click();
  await field(dialog(page), "Image reference").fill(
    "quay.io/konveyor/quarkus-skills:1"
  );
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(toast(page, "Skill collection created")).toBeVisible();

  await page.getByRole("link", { name: "Quarkus bundle" }).click();
  await expect(
    main(page).getByText("quay.io/konveyor/quarkus-skills:1")
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Skills (3)" })).toBeVisible();

  await openAction(page, "Edit");
  await dialog(page).getByRole("radio", { name: "Always followed" }).check();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(toast(page, "Skill collection updated")).toBeVisible();
  await expect(main(page).getByText("Always followed")).toHaveCount(3);
  expectHealthy(diagnostics);
});

test("a skill taken out of a collection no longer shows it", async ({
  page,
  diagnostics,
}) => {
  await gotoWorld(page, "/skills/collections/1", { role: "admin" });
  await openAction(page, "Edit");
  await dialog(page)
    .getByRole("button", { name: "Remove Spring Boot to Quarkus migration" })
    .click();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(toast(page, "Skill collection updated")).toBeVisible();

  await spaNavigate(page, "/skills/1?tab=usage");
  await expect(attachedTo(page)).toBeVisible();
  await expect(
    main(page).getByRole("link", { name: "Java modernization foundation" })
  ).toHaveCount(0);
  expectHealthy(diagnostics);
});

test("Escape closes an open picker first, then the form", async ({ page }) => {
  await gotoWorld(page, "/skills/16", { role: "admin" });
  await openAction(page, "Edit");
  await dialog(page).getByRole("combobox", { name: "Archetypes" }).click();
  await page.getByRole("menuitem", { name: "Java EE Application" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(
    dialog(page).getByRole("button", { name: "Remove Java EE Application" })
  ).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Test with an agent starts a run that has the skill", async ({ page }) => {
  await gotoWorld(page, "/skills/16", { role: "architect" });
  await openAction(page, "Test with an agent");
  await pickTypeahead(page, "agent-test-agent-select", "Code Migrator");
  await pickTypeahead(
    page,
    "agent-test-application-select",
    "Customer Management"
  );
  await field(dialog(page), "Task").fill("Upgrade the web layer");
  await dialog(page).getByRole("button", { name: "Start test run" }).click();
  await page.getByRole("link", { name: "View test run" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: /^Test run / })
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Spring Boot 3 upgrade", exact: true })
  ).toBeVisible();
});

test("the content's own title is not a second page title", async ({ page }) => {
  await gotoWorld(page, "/skills/1");
  await expect(
    main(page).getByRole("heading", { level: 2, name: "Content" })
  ).toBeVisible();
  await expect(
    main(page).getByRole("heading", { level: 3 }).first()
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
});
