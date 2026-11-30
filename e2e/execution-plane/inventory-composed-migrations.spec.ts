/**
 * The inventory Migration column as every Hub serves it today: with
 * `applicationMigrations` off, the UI composes each application's migration
 * view from the AgentWorkflowRuns list and its own preflight (the
 * composed path), with no request to the proposed aggregate.
 *
 * The default suite (`MOCK=stub`) turns every proposed capability on, so it
 * reads the aggregate. This spec runs only against a mock dev server that
 * serves the Hub's own routes and no proposed one, which turns every
 * proposed capability off:
 *
 *   MOCK=stub=agentic,applications,archetypes,assessments,questionnaires,stakeholders,platforms,dev-support \
 *     AUTH_REQUIRED=false npm run start:dev -w client -- --port 7016
 *   PLAYWRIGHT_HUB_ROUTES_ONLY=true PLAYWRIGHT_BASE_URL=http://127.0.0.1:7016 \
 *     npm run test:e2e:mock -- e2e/execution-plane/inventory-composed-migrations.spec.ts
 */
import {
  AGENTIC_STATUS,
  expect,
  expectHealthy,
  expectNoBrokenText,
  gotoWorld,
  main,
  migrationCell,
  test,
  waitForInventory,
} from "../support";

test.skip(
  process.env.PLAYWRIGHT_HUB_ROUTES_ONLY !== "true",
  "needs a mock that serves only the Hub's routes (see the header)"
);

test.describe("Inventory migration column, composed", () => {
  test("composes each status from the workflow runs, without the aggregate", async ({
    page,
    diagnostics,
  }) => {
    const aggregateReads: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/hub/agentic/applicationmigrations"))
        aggregateReads.push(request.url());
    });
    const runsRead = page.waitForRequest((request) =>
      /\/hub\/agentic\/workflowruns(\?|$)/.test(request.url())
    );
    await gotoWorld(page, "/applications", { scenario: "configured" });
    await waitForInventory(page);
    await runsRead;
    for (const [application, status] of [
      // No run: the client preflight has nothing against it.
      ["Customer Management", "Ready to start"],
      // The latest workflow run of each.
      ["Batch Settlement", "Running"],
      ["Claims Processing", "Succeeded"],
      ["Partner Portal", "Failed"],
    ] as const) {
      await expect(
        migrationCell(page, application).locator(AGENTIC_STATUS)
      ).toHaveText(status);
    }
    // A running run names its plan, read from the Workflows list.
    await expect(migrationCell(page, "Batch Settlement")).toContainText(
      "Legacy Java runtime modernization"
    );
    expect(aggregateReads).toEqual([]);
    await expectNoBrokenText(main(page));
    expectHealthy(diagnostics);
  });

  test("a run waiting at a stage reads as running without stageApproval", async ({
    page,
    diagnostics,
  }) => {
    await gotoWorld(page, "/applications", { scenario: "actionRequired" });
    await waitForInventory(page);
    // The Hub's runs do not say a stage waits for a decision: the run is
    // still running (approvals happen live, on the stage run page).
    await expect(
      migrationCell(page, "Customer Management").locator(AGENTIC_STATUS)
    ).toHaveText("Running");
    await expect(main(page)).not.toContainText("Action required");
    expectHealthy(diagnostics);
  });
});
