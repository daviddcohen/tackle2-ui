/**
 * Journey 1 (configured): pick apps -> preflight -> start -> plan run detail, all via clicks.
 * Customer Management (Java EE Application) has two target profiles with a
 * migration plan, so with "Use the migration plan of each target profile" the
 * journey picks the one it runs on (Quarkus 3.x, Java EE to Quarkus).
 */

const QUARKUS = "Quarkus 3.x";
import {
  AGENTIC_STATUS,
  afterClock,
  approveButton,
  approveStage,
  countWithMigrationStatus,
  expect,
  gotoWorld,
  migrationCell,
  openBulkRunMigration,
  pickMenuOption,
  pickRunTargetProfile,
  test,
  waitForInventory,
} from "../support";

test.describe("Start migration journey", () => {
  test("starting one ready application lands on its plan run with the app listed", async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { scenario: "configured" });
    await waitForInventory(page);
    const dialog = await openBulkRunMigration(page, ["Customer Management"]);
    await pickRunTargetProfile(page, dialog, "Customer Management", QUARKUS);
    await dialog.getByRole("button", { name: "Run on 1 application" }).click();
    await expect(page).toHaveURL(/\/plan-runs\/[^/?]+(\?|$)/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /^Run #\d+: /
    );
    const summary = page.getByRole("main").locator("dl").first();
    await expect(
      summary.getByRole("link", { name: "Customer Management" })
    ).toBeVisible();
    // Each opening defaults to a fresh branch.
    await expect(summary).toContainText(/konveyor\/migration-\d+/);
    // Breadcrumb returns to the inventory the journey started from.
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "Application inventory" })
      .click();
    await waitForInventory(page);
  });

  test("Skills by stage previews one table per run Run starts, ready applications only", async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { scenario: "configured" });
    await waitForInventory(page);
    // Claims Processing is blocked (Run #1 already migrated it).
    const dialog = await openBulkRunMigration(page, [
      "Advisor Workbench API",
      "Claims Processing",
      "Customer Management",
      "Order Service",
    ]);
    await pickRunTargetProfile(page, dialog, "Customer Management", QUARKUS);
    const toggle = dialog.getByRole("button", {
      name: "Review skills by stage",
    });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    // Several plan runs: an exclusion covers the run it is made in.
    await expect(
      dialog.getByText(
        "Clear a skill to leave it out of every stage and every application in the plan run.",
        { exact: true }
      )
    ).toBeVisible();
    const runTitles = dialog.getByRole("heading", { level: 2 });
    await expect(runTitles).toHaveText([
      ".NET Framework to .NET 8: 1 application",
      "Java EE to Quarkus: 1 application",
      "Spring Boot to Quarkus: 1 application",
    ]);
    const quarkus = dialog.getByRole("grid", {
      name: "Skills by stage with Java EE to Quarkus",
    });
    const everyStage = quarkus.getByRole("heading", {
      name: "Every stage: Customer Management",
    });
    await expect(everyStage).toBeVisible();
    // One application per run: its groups start open; names are plain text
    // in the dialog.
    const row = quarkus.getByRole("row", {
      name: /Corporate coding standards/,
    });
    await expect(row).toContainText("Application: Customer Management");
    await expect(quarkus.getByRole("link")).toHaveCount(0);
    await expect(
      dialog.getByRole("heading", { name: "Every stage: Claims Processing" })
    ).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: "Run on 3 applications" })
    ).toBeEnabled();
  });

  test("target branch typed in preflight is carried to the run", async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { scenario: "configured" });
    await waitForInventory(page);
    const dialog = await openBulkRunMigration(page, ["Customer Management"]);
    await pickRunTargetProfile(page, dialog, "Customer Management", QUARKUS);
    await dialog
      .getByRole("textbox", { name: /Target branch/ })
      .fill("feature/e2e-branch");
    await dialog.getByRole("button", { name: "Run on 1 application" }).click();
    await expect(page).toHaveURL(/\/plan-runs\/[^/?]+(\?|$)/);
    await expect(page.getByRole("main").locator("dl").first()).toContainText(
      "feature/e2e-branch"
    );
  });

  test("Plan override is used for the new run", async ({ page }) => {
    await gotoWorld(page, "/applications", { scenario: "configured" });
    await waitForInventory(page);
    const dialog = await openBulkRunMigration(page, ["Customer Management"]);
    await dialog
      .getByLabel("Use one migration plan for all applications")
      .check();
    await dialog.getByRole("button", { name: "Migration plan to run" }).click();
    await pickMenuOption(page, "Node.js runtime modernization");
    await expect(
      dialog.getByRole("row", { name: /Customer Management/ })
    ).toContainText("Node.js runtime modernization");
    await dialog.getByRole("button", { name: "Run on 1 application" }).click();
    await expect(page).toHaveURL(/\/plan-runs\/[^/?]+(\?|$)/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Node.js runtime modernization"
    );
  });

  // Regression guard: with "Use the migration plan of each target profile", each app resolves to its own Plan but the mock creates a
  // single PlanRun for the first Plan whose archetype matches ANY selected app.
  test("recommended Plan run matches the Plan resolved in preflight", async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { scenario: "configured" });
    await waitForInventory(page);
    const dialog = await openBulkRunMigration(page, ["Customer Management"]);
    await pickRunTargetProfile(page, dialog, "Customer Management", QUARKUS);
    await expect(
      dialog.getByRole("row", { name: /Customer Management/ })
    ).toContainText("Java EE to Quarkus");
    await dialog.getByRole("button", { name: "Run on 1 application" }).click();
    await expect(page).toHaveURL(/\/plan-runs\/[^/?]+(\?|$)/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Java EE to Quarkus"
    );
  });

  // Regression guard: starting a run must not switch the whole mock world to "running", which would flip
  // EVERY application to Running and clear the per-application "started" overrides.
  test("starting one application does not change other applications' status", async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { scenario: "configured" });
    await waitForInventory(page);
    const dialog = await openBulkRunMigration(page, ["Customer Management"]);
    await pickRunTargetProfile(page, dialog, "Customer Management", QUARKUS);
    await dialog.getByRole("button", { name: "Run on 1 application" }).click();
    await expect(page).toHaveURL(/\/plan-runs\/[^/?]+(\?|$)/);
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "Application inventory" })
      .click();
    await waitForInventory(page);
    await expect(
      migrationCell(page, "Order Service").locator(AGENTIC_STATUS)
    ).toHaveText("Ready to start");
    expect(await countWithMigrationStatus(page, "Running")).toBeLessThanOrEqual(
      1
    );
  });

  // Regression guard: list rows show raw fixture status; detail rows are re-projected by scenario.
  test("new run shows the same status in the Plan Runs list and the run detail", async ({
    page,
  }) => {
    await gotoWorld(page, "/applications", { scenario: "configured" });
    await waitForInventory(page);
    const dialog = await openBulkRunMigration(page, ["Customer Management"]);
    await pickRunTargetProfile(page, dialog, "Customer Management", QUARKUS);
    await dialog.getByRole("button", { name: "Run on 1 application" }).click();
    await expect(page).toHaveURL(/\/plan-runs\/[^/?]+(\?|$)/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Run #/);
    const title = await page.getByRole("heading", { level: 1 }).innerText();
    const detailStatus = await page
      .getByRole("main")
      .locator(AGENTIC_STATUS)
      .first()
      .innerText();
    await page.getByRole("link", { name: "Plan runs" }).click();
    await expect(
      page.getByRole("row", { name: new RegExp(title.replace(/[#:]/g, ".")) })
    ).toContainText(detailStatus);
  });

  // With the default interactive execution policy a started run pauses at
  // every stage that requires approval; approving each one on the plan run
  // page lets it reach Succeeded.
  test("a started run pauses for approval and succeeds after each approval", async ({
    page,
  }) => {
    await page.clock.install();
    await gotoWorld(page, "/applications", { scenario: "configured" });
    await waitForInventory(page);
    const dialog = await openBulkRunMigration(page, ["Customer Management"]);
    // Java lift and shift has two approval gates.
    await dialog
      .getByLabel("Use one migration plan for all applications")
      .check();
    await dialog.getByRole("button", { name: "Migration plan to run" }).click();
    await pickMenuOption(page, "Java lift and shift");
    await dialog.getByRole("button", { name: "Run on 1 application" }).click();
    await expect(page).toHaveURL(/\/plan-runs\/[^/?]+(\?|$)/);
    const status = page.getByRole("main").locator(AGENTIC_STATUS).first();
    const approve = approveButton(page);
    let approvals = 0;
    for (let i = 0; i < 4; i++) {
      // Each stage runs for a few seconds of the fake clock.
      await expect
        .poll(
          afterClock(page, 5, async () =>
            (await approve.count()) > 0 ? "approve" : await status.textContent()
          )
        )
        .toMatch(/approve|Succeeded/);
      if ((await approve.count()) === 0) break;
      await approveStage(page);
      approvals++;
      await expect(approve).toHaveCount(0);
    }
    expect(approvals).toBe(2);
    await expect
      .poll(afterClock(page, 5, async () => status.textContent()))
      .toBe("Succeeded");
  });
});
