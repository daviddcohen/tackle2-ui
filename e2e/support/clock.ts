/**
 * Playwright's fake clock as the mock clock. The mock handlers run in the
 * page and read the page's clock, so after `page.clock.install()` (before the
 * page opens) a test moves mock run progress, polling and React Query retries
 * forward instead of waiting for them. The `loading` delay is the exception:
 * the mock service worker waits it out, outside the page's clock.
 */
import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures";

/** Lets fetches started by fired timers reach the network layer. */
const flush = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));

/** Advances the fake clock one second at a time. */
export const advanceClock = async (page: Page, seconds: number) => {
  for (let second = 0; second < seconds; second++) {
    await page.clock.runFor(1_000);
    await flush(page);
  }
};

/** An `expect.poll` callback: `read` after `seconds` more of the fake clock. */
export const afterClock =
  <T>(page: Page, seconds: number, read: () => Promise<T>) =>
  async () => {
    await advanceClock(page, seconds);
    return read();
  };

/**
 * Waits until `locator` shows, moving the fake clock `seconds` between looks
 * (React Query retries, polling and mock run progress).
 */
export const expectVisibleAfterClock = (
  page: Page,
  locator: Locator,
  seconds = 2
) =>
  expect.poll(afterClock(page, seconds, () => locator.isVisible())).toBe(true);

/**
 * Waits until `locator` shows, moving the fake clock one second at a time
 * for at most `seconds` of it. The limit is on the fake clock: a slow machine
 * takes longer in real time but is allowed the same polling and retry time.
 */
export const expectVisibleWithinClock = async (
  page: Page,
  locator: Locator,
  seconds: number
) => {
  for (let second = 0; second < seconds; second++) {
    if (await locator.isVisible()) break;
    await advanceClock(page, 1);
  }
  await expect(locator).toBeVisible();
};
