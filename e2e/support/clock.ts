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

/** The fake seconds a wait moves the clock at least: polls and retries fit. */
const AT_LEAST_SECONDS = 60;

/** The real time a wait has at least, as `expect.timeout` allows. */
const AT_LEAST_MS = 8_000;

/**
 * Waits until `assertion` passes, moving the fake clock one second between
 * looks (React Query retries, polling and mock run progress). It gives up
 * only after 60 s of the fake clock and 8 s of real time, within the test's
 * own timeout. `expect.poll` has the 8 s alone, and a slow machine fits fewer
 * fake seconds in them. `assertion` looks once: `expect(await read()).toBe(...)`,
 * not a web-first assertion, which waits by itself.
 */
export const expectWithinClock = async (
  page: Page,
  assertion: () => Promise<void>
) => {
  const until = Date.now() + AT_LEAST_MS;
  for (
    let second = 0;
    second < AT_LEAST_SECONDS || Date.now() < until;
    second++
  ) {
    const passes = await assertion().then(
      () => true,
      () => false
    );
    if (passes) return;
    await advanceClock(page, 1);
  }
  await assertion();
};

/** `expectWithinClock` for `locator` to show. */
export const expectVisibleWithinClock = (page: Page, locator: Locator) =>
  expectWithinClock(page, async () =>
    expect(await locator.isVisible(), `${locator} is visible`).toBe(true)
  );
