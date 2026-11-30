/**
 * The agent run views on narrow screens: below 768 px the logs toolbar and
 * the transcript reflow to fit a phone, and from 768 px up the logs
 * toolbar keeps its one row.
 *
 * Stages used (run 1 = Java EE to Quarkus): configured, stage 1 has a saved
 * log; running, stage 2 (Migrate) has a live log. Test run 9002 of agent 2
 * failed, so its tool calls open with their output.
 */
import type { Locator, Page } from "@playwright/test";

import { type Scenario, expect, gotoWorld, main, test } from "../support";

const openLogs = (
  page: Page,
  stageId: string,
  scenario: Scenario,
  stage?: number
) =>
  gotoWorld(page, `/plan-runs/1/stages/${stageId}`, {
    scenario,
    stage,
    params: { tab: "logs" },
  });

/** The logs toolbar's items, once its last one (Download) shows. */
const toolbarItems = async (page: Page) => {
  await expect(
    main(page).getByRole("button", { name: "Download" })
  ).toBeVisible();
  return main(page).locator(".pf-v6-c-log-viewer .pf-v6-c-toolbar__item").all();
};

const boxes = (items: Locator[]) =>
  Promise.all(
    items.map(async (item) => {
      const box = await item.boundingBox();
      expect(box).not.toBeNull();
      return box!;
    })
  );

test.describe("Agent run views on narrow screens", () => {
  for (const [state, stageId, scenario, stage] of [
    ["saved", "1", "configured", undefined],
    ["live", "2", "running", 2],
  ] as const) {
    test(`at 320 px the ${state} logs toolbar keeps to the screen`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 900 });
      await openLogs(page, stageId, scenario, stage);
      if (state === "live") {
        await expect(
          main(page).getByRole("button", { name: "Pause following" })
        ).toBeVisible();
      }
      const items = await toolbarItems(page);
      for (const box of await boxes(items)) {
        expect(box.x + box.width).toBeLessThanOrEqual(320);
      }
    });
  }

  test("from 768 px the live logs toolbar keeps one row", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await openLogs(page, "2", "running", 2);
    await expect(
      main(page).getByRole("button", { name: "Pause following" })
    ).toBeVisible();
    const items = await boxes(await toolbarItems(page));
    // One row: every item starts above the end of every other.
    const lowestTop = Math.max(...items.map((box) => box.y));
    const highestBottom = Math.min(...items.map((box) => box.y + box.height));
    expect(lowestTop).toBeLessThan(highestBottom);
  });

  test("at 320 px a tool call's output has room to be read", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await gotoWorld(page, "/agents/2/test-runs/9002", {
      scenario: "configured",
    });
    const output = main(page)
      .getByRole("region", { name: /^Output of / })
      .first();
    await expect(output).toBeVisible();
    // With the desktop gutter and padding it was 58 px wide.
    expect((await output.boundingBox())!.width).toBeGreaterThanOrEqual(120);
  });
});
