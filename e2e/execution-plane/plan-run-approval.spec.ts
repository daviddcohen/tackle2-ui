/**
 * Run #2 (Spring Boot to Quarkus: Analyze -> Migrate -> Validate) in the actionRequired scenario.
 * Stage 1 (Analyze) requires approval; stages 2-3 do not.
 */
import {
  AGENTIC_STATUS,
  afterClock,
  approveButton,
  approveStage,
  expect,
  gotoWorld,
  main,
  mainHeading,
  stageLinks,
  stageStatus,
  test,
} from "../support";

test.describe("Plan run approval", () => {
  test("awaiting stage leads the run with an approval call to action", async ({
    page,
  }) => {
    await gotoWorld(page, "/plan-runs", { scenario: "actionRequired" });
    await page.getByRole("link", { name: /Run #2/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Run #2: Spring Boot to Quarkus"
    );
    await expect(
      page.getByRole("heading", { name: /Analyze needs approval/ })
    ).toBeVisible();
    await expect(stageStatus(page, "Analyze")).toHaveText("Action required");
    await expect(stageStatus(page, "Migrate")).toHaveText("Pending");
    await expect(approveButton(page)).toBeEnabled();
  });

  test("approve advances to the next stage and shows a running stage", async ({
    page,
  }) => {
    await gotoWorld(page, "/plan-runs/2", {
      scenario: "actionRequired",
      stage: 1,
    });
    await approveStage(page);
    // The server advances the run.
    await expect(stageStatus(page, "Analyze")).toHaveText("Succeeded");
    await expect(stageStatus(page, "Migrate")).toHaveText("Running");
    await expect(approveButton(page)).toHaveCount(0);
  });

  test("approving the final stage completes the run", async ({ page }) => {
    // Run #1's last stage waits for approval at stage 3.
    await gotoWorld(page, "/plan-runs/1", {
      scenario: "actionRequired",
      stage: 3,
    });
    await approveStage(page);
    await expect(mainHeading(page)).toHaveText(/^Run #1/);
    await expect(main(page).locator(AGENTIC_STATUS).first()).toHaveText(
      "Succeeded"
    );
    await expect(approveButton(page)).toHaveCount(0);
    await expect(main(page).getByText("Running", { exact: true })).toHaveCount(
      0
    );
  });

  test("a stage link opens the stage run detail with matching status", async ({
    page,
  }) => {
    await gotoWorld(page, "/plan-runs/2", {
      scenario: "actionRequired",
      stage: 1,
    });
    await stageLinks(page).first().click();
    await expect(page).toHaveURL(/\/plan-runs\/2\/stages\/4(\?|$)/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Analyze");
    // The stage status is in the status line under the title.
    await expect(main(page).locator(AGENTIC_STATUS).first()).toHaveText(
      "Action required"
    );
    await expect(approveButton(page)).toBeVisible();
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "Run #2: Spring Boot to Quarkus" })
      .click();
    await expect(page).toHaveURL(/\/plan-runs\/2(\?|$)/);
  });

  // Regression guard: a stage first rendered as Pending that later becomes AwaitingApproval on the
  // same, already-mounted page must bring back the Approve button.
  // Run #4 (Java lift and shift) has a second approval gate on its last stage ("Review
  // security"); with the interactive policy the server stops there after ~12 s
  // of the fake clock.
  test("a stage that transitions to awaiting approval gets the approval alert", async ({
    page,
  }) => {
    await page.clock.install();
    await gotoWorld(page, "/plan-runs/4", {
      scenario: "actionRequired",
      stage: 1,
    });
    await page.evaluate(() =>
      fetch("/hub/prototype/agentic/execution-policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interactionMode: "interactive" }),
      })
    );
    await approveStage(page);
    await expect(stageStatus(page, "Containerize")).toHaveText("Running");
    // Next approval gate on the same, already-mounted page.
    await expect
      .poll(
        afterClock(page, 5, async () =>
          (await stageStatus(page, "Review security").textContent())?.trim()
        )
      )
      .toBe("Action required");
    await expect(approveButton(page)).toBeVisible();
  });

  // Regression guard: approving on the stage run page must change the stored run, not a
  // projection that re-applies AwaitingApproval so the click appears to do nothing.
  test("approving from the stage run detail page changes the stage status", async ({
    page,
  }) => {
    await gotoWorld(page, "/plan-runs/2/stages/4", {
      scenario: "actionRequired",
      stage: 1,
    });
    await approveStage(page);
    await expect(main(page).locator(AGENTIC_STATUS).first()).toHaveText(
      /^(Running|Succeeded)$/
    );
  });

  // Regression guard: plan-run-detail offers Approve for any AwaitingApproval stage, stage-run-detail only
  // when stage.requiresApproval; Migrate (requiresApproval=false) shows no action on its own page.
  test("stage run detail offers approval whenever the run detail does", async ({
    page,
  }) => {
    await gotoWorld(page, "/plan-runs/2", {
      scenario: "actionRequired",
      stage: 2,
    });
    await expect(stageStatus(page, "Migrate")).toHaveText("Action required");
    await expect(approveButton(page)).toBeVisible();
    await stageLinks(page).nth(1).click();
    await expect(page).toHaveURL(/\/stages\/5(\?|$)/);
    await expect(approveButton(page)).toBeVisible();
  });

  test("failed stage shows error output and a recovery action", async ({
    page,
  }) => {
    await gotoWorld(page, "/plan-runs/2", { scenario: "failed", stage: 1 });
    await expect(
      page.getByText(/Unable to resolve dependency tree/).first()
    ).toBeVisible();
    await expect(stageStatus(page, "Analyze")).toHaveText("Failed");
    // Recovery: the failed alert offers "Run migration plan" (preflight
    // prefilled with the run's apps, plan and branch).
    await expect(
      page.getByRole("heading", { name: /Analyze failed/ })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Run migration plan" })
    ).toBeVisible();
  });
});
