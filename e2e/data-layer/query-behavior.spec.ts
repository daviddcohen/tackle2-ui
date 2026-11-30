/**
 * Query behavior seen from the network: no requests for unusable ids, no
 * retries on 404, and no failing requests on healthy pages. Polling lives in
 * polling.spec.ts.
 */
import { expect, gotoWorld, mainHeading, stageLinks, test } from "../support";

test("plan run detail renders from the run snapshot without failing requests", async ({
  page,
  diagnostics,
}) => {
  const planRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/hub/agentic/workflows/"))
      planRequests.push(request.url());
  });
  await gotoWorld(page, "/plan-runs/1", { scenario: "completed" });
  await expect(mainHeading(page)).toHaveText("Run #1: Java EE to Quarkus");
  await expect(stageLinks(page).first()).toBeVisible();
  expect(
    planRequests.filter((url) => /\/workflows\/0(\?|$)/.test(url))
  ).toEqual([]);
  expect(diagnostics.failedHubRequests).toEqual([]);
});

test("an unknown plan run shows not-found after a single request (no retries on 404)", async ({
  page,
}) => {
  // A plan run is the batch of workflow runs with its label: the page reads
  // the workflow runs list and finds none.
  const hits: string[] = [];
  page.on("request", (request) => {
    if (/\/hub\/agentic\/workflowruns(\?|$)/.test(request.url()))
      hits.push(request.url());
  });
  await gotoWorld(page, "/plan-runs/99999", { scenario: "completed" });
  // With retries the not-found state would only appear after 3 more requests.
  await expect(page.getByText(/not found/i).first()).toBeVisible();
  expect(hits.length).toBeGreaterThanOrEqual(1);
  expect(hits.length).toBeLessThanOrEqual(2);
});

test("an unknown application shows not-found after a single request (no retries on 404)", async ({
  page,
}) => {
  const hits: string[] = [];
  page.on("request", (request) => {
    if (/\/hub\/applications\/99999(\?|$)/.test(request.url()))
      hits.push(request.url());
  });
  await gotoWorld(page, "/applications/99999");
  await expect(mainHeading(page)).toHaveText("Application not found");
  expect(hits.length).toBeGreaterThanOrEqual(1);
  expect(hits.length).toBeLessThanOrEqual(2);
});

for (const path of ["/skills/abc", "/agents/abc", "/skills/collections/abc"]) {
  test(`${path} is not sent to the API as NaN`, async ({ page }) => {
    const nanRequests: string[] = [];
    page.on("request", (request) => {
      if (/\/hub\/.*\/NaN(\?|$)/.test(request.url()))
        nanRequests.push(request.url());
    });
    await gotoWorld(page, path);
    await expect(page.getByText(/not found/).first()).toBeVisible();
    expect(nanRequests).toEqual([]);
  });
}
