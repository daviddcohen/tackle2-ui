/**
 * What a page shows while the Hub does not answer, and that it catches up by
 * itself. Time is driven with Playwright's fake clock. The polling rules are
 * held by unit tests (`client/src/app/queries/`).
 */
import {
  expect,
  expectVisibleWithinClock,
  expectWithinClock,
  gotoWorld,
  main,
  planRunRows,
  setMockFlags,
  test,
} from "../support";

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test("the plan runs list keeps its runs through a Hub outage and catches up after it", async ({
  page,
}) => {
  await gotoWorld(page, "/plan-runs", { scenario: "running" });
  const first = planRunRows(page).first().locator('a[href^="/plan-runs/"]');
  await expect(first).toBeVisible();
  const run = main(page).getByRole("link", {
    name: await first.innerText(),
    exact: true,
  });

  await setMockFlags(page, { apiError: true });
  const stale = main(page).getByRole("heading", {
    name: /The information shown could not be refreshed/,
  });
  await expectVisibleWithinClock(page, stale);
  // The runs stay, with the Hub's answer and Try again.
  await expect(run).toBeVisible();
  await expect(
    main(page).getByText("The agentic API dependency is unavailable.")
  ).toBeVisible();
  await expect(
    main(page).getByRole("button", { name: "Try again" })
  ).toBeVisible();

  // Back: the next poll clears the alert, without a reload or a click.
  await setMockFlags(page, { apiError: false });
  await expectWithinClock(page, async () =>
    expect(await stale.count()).toBe(0)
  );
  await expect(run).toBeVisible();
});

test("the inventory recovers by itself from a Hub outage at its first load", async ({
  page,
}) => {
  await gotoWorld(page, "/applications", { apiError: true });
  const error = main(page).getByText("Unable to connect");
  await expectVisibleWithinClock(page, error);

  await setMockFlags(page, { apiError: false });
  await expectVisibleWithinClock(
    page,
    main(page).getByText("Customer Management").first()
  );
  await expect(error).toHaveCount(0);
});
