/** The agent run views on a narrow screen: nothing is cut or unreadable. */
import { expect, gotoPlanRun, gotoWorld, main, test } from "../support";

test.use({ viewport: { width: 320, height: 900 } });

test("the logs toolbar keeps to the screen", async ({ page }) => {
  await gotoPlanRun(
    page,
    "java-ee-to-quarkus",
    "Customer Management",
    { scenario: "running", stage: 2, params: { tab: "logs" } },
    "/stages/migrate"
  );
  // A live log has the most buttons. While it loads, the toolbar shows without
  // the log viewer.
  await expect(
    main(page)
      .locator(".pf-v6-c-log-viewer")
      .getByRole("button", { name: "Pause following" })
  ).toBeVisible();
  const items = await main(page)
    .locator(".pf-v6-c-log-viewer .pf-v6-c-toolbar__item")
    .all();
  expect(items.length).toBeGreaterThan(0);
  for (const item of items) {
    const box = (await item.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
});

test("the transcript keeps to the screen, with room for a tool call's output", async ({
  page,
}) => {
  // A failed test run: its tool calls open with their output.
  await gotoWorld(page, "/agents/2?tab=runs", { scenario: "configured" });
  await main(page)
    .getByRole("grid", { name: "Test runs" })
    .getByRole("row", { name: /Failed/ })
    .getByRole("link", { name: /^2-test-/ })
    .click();
  const output = main(page)
    .getByRole("region", { name: /^Output of / })
    .first();
  await expect(output).toBeVisible();
  expect((await output.boundingBox())!.width).toBeGreaterThanOrEqual(120);
  expect(
    await main(page)
      .getByRole("region", { name: "Transcript", exact: true })
      .evaluate((box) => box.scrollWidth <= box.clientWidth)
  ).toBe(true);
});
