/**
 * Notification Service's Spring Boot to Quarkus run (Analyze -> Migrate ->
 * Validate) in the actionRequired scenario. Stage 1 (Analyze) requires
 * approval; stages 2-3 do not.
 */
import {
  AGENTIC_STATUS,
  approveButton,
  approveStage,
  expect,
  gotoPlanRun,
  gotoWorld,
  main,
  planRunNameOf,
  stageStatus,
  test,
} from "../support";

const PLAN = "spring-boot-to-quarkus";
const APPLICATION = "Notification Service";

test.describe("Plan run approval", () => {
  test("from the list to a run that waits: approve, and its next stage runs", async ({
    page,
  }) => {
    await gotoWorld(page, "/plan-runs", { scenario: "actionRequired" });
    const name = await planRunNameOf(page, PLAN, APPLICATION);
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `Plan run ${name}`
    );
    await expect(
      page.getByRole("heading", { name: /Analyze needs approval/ })
    ).toBeVisible();
    await expect(stageStatus(page, "Analyze")).toHaveText("Action required");
    await approveStage(page);
    // The server advances the run.
    await expect(stageStatus(page, "Analyze")).toHaveText("Succeeded");
    await expect(stageStatus(page, "Migrate")).toHaveText("Running");
    await expect(approveButton(page)).toHaveCount(0);
  });

  test("approving from the stage run detail page changes the stage status", async ({
    page,
  }) => {
    await gotoPlanRun(
      page,
      PLAN,
      APPLICATION,
      { scenario: "actionRequired", stage: 1 },
      "/stages/analyze"
    );
    await approveStage(page);
    await expect(main(page).locator(AGENTIC_STATUS).first()).toHaveText(
      /^(Running|Succeeded)$/
    );
  });
});
