/**
 * The transcript and the logs on the stage page, as only a real browser shows
 * them: scrolling, following, a very long log and downloads.
 *
 * The mock adds a transcript entry about every 5 s and a log line about every
 * second to a running stage. It reads the page's clock, so the tests of a
 * growing view install Playwright's clock and move it instead of waiting.
 */
import * as fs from "node:fs/promises";

import type { Locator, Page } from "@playwright/test";

import { expect, expectWithinClock, gotoPlanRun, main, test } from "../support";

/** Opens stage 2 of a Java EE to Quarkus run, which is running. */
const openRunningStage = (page: Page, tabKey: string) =>
  gotoPlanRun(
    page,
    "java-ee-to-quarkus",
    "Customer Management",
    { scenario: "running", stage: 2, params: { tab: tabKey } },
    "/stages/migrate"
  );

/** Opens a stage of a Java EE to Quarkus run that ended. */
const openEndedStage = (page: Page, stageId: string, tabKey: string) =>
  gotoPlanRun(
    page,
    "java-ee-to-quarkus",
    "Claims Processing",
    { scenario: "configured", params: { tab: tabKey } },
    `/stages/${stageId}`
  );

const transcript = (page: Page) =>
  main(page).getByRole("region", { name: "Transcript", exact: true });
const transcriptMessages = (page: Page) =>
  transcript(page).getByRole("region", { name: /^Message from / });

const logRegion = (page: Page) =>
  main(page).getByRole("region", { name: / log$/ });
const logScroller = (page: Page) =>
  logRegion(page).locator(".pf-v6-c-log-viewer__scroll-container");
const logLines = (page: Page) =>
  logRegion(page).locator(".pf-v6-c-log-viewer__text");
/** The number of the last line that the log viewer has rendered. */
const lastLogLine = async (page: Page) =>
  Number(
    await logRegion(page)
      .locator(".pf-v6-c-log-viewer__index")
      .last()
      .innerText()
  );

const scrollTop = (box: Locator) => box.evaluate((el) => el.scrollTop);
/** How far below the view the end of a scrolling box is, in px. */
const toEnd = (box: Locator) =>
  box.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
/** The box is at its end, but for the padding below a list. */
const expectAtEnd = (box: Locator) =>
  expect.poll(() => toEnd(box)).toBeLessThanOrEqual(40);

/**
 * A view that grows follows its end. It lets go when the reader scrolls up,
 * keeps their place, and follows again after `resume`.
 */
const expectFollows = async (page: Page, box: Locator, resume: Locator) => {
  const height = () => box.evaluate((el) => el.scrollHeight);
  const expectToGrow = async () => {
    const before = await height();
    await expectWithinClock(page, async () =>
      expect(await height()).toBeGreaterThan(before)
    );
  };
  await page.clock.fastForward(60_000);
  await expectWithinClock(page, async () =>
    expect(
      await box.evaluate((el) => el.scrollHeight - el.clientHeight)
    ).toBeGreaterThan(300)
  );
  await expectAtEnd(box);

  await box.hover();
  await page.mouse.wheel(0, -200);
  await expect(resume).toBeVisible();
  const place = await scrollTop(box);
  await expectToGrow();
  expect(await scrollTop(box)).toBe(place);

  await resume.click();
  await expectAtEnd(box);
  await expectToGrow();
  await expectAtEnd(box);
};

test.describe("Transcript", () => {
  test("follows a running stage until the reader scrolls up", async ({
    page,
  }) => {
    await page.clock.install();
    await openRunningStage(page, "transcript");
    await expect(transcriptMessages(page).first()).toBeVisible();
    await expectFollows(
      page,
      transcript(page),
      main(page).getByRole("button", { name: "Back to latest" })
    );
  });

  test("fills the page and scrolls inside, from its start once the stage ended", async ({
    page,
  }) => {
    await openEndedStage(page, "validate", "transcript");
    // The agent's words can show after its tool calls, and make the transcript
    // longer: PatternFly loads its Markdown code separately.
    await expect(
      transcript(page).getByText(/^Starting "Validate"/)
    ).toBeVisible();
    const box = (await transcript(page).boundingBox())!;
    const area = (await main(page).boundingBox())!;
    // The section's padding is below it.
    const gap = area.y + area.height - (box.y + box.height);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(40);

    expect(await scrollTop(transcript(page))).toBe(0);
    await main(page).getByRole("button", { name: "Back to latest" }).click();
    await expectAtEnd(transcript(page));
    await main(page).getByRole("button", { name: "Back to top" }).click();
    await expect.poll(() => scrollTop(transcript(page))).toBe(0);
  });
});

test.describe("Logs", () => {
  test("follow a running stage until the reader scrolls up", async ({
    page,
  }) => {
    await page.clock.install();
    await openRunningStage(page, "logs");
    await expect(logLines(page).first()).toBeVisible();
    await expectFollows(
      page,
      logScroller(page),
      logRegion(page).getByRole("button", { name: "Resume following" })
    );
  });

  // The saved log of the Migrate stage has more than 24,000 lines.
  test("open at the end of a very long log, which scrolls from the keyboard", async ({
    page,
  }) => {
    await openEndedStage(page, "migrate", "logs");
    await expectAtEnd(logScroller(page));
    expect(await lastLogLine(page)).toBeGreaterThan(20_000);

    await logRegion(page).getByRole("button", { name: "Download" }).focus();
    await page.keyboard.press("Tab");
    await expect(logScroller(page)).toBeFocused();
    await page.keyboard.press("PageUp");
    await expect.poll(() => toEnd(logScroller(page))).toBeGreaterThan(100);
  });

  // Apart from the test above: a search that starts while the browser still
  // scrolls after PageUp does not reach its match.
  test("find the first match of a very long log, far from its end", async ({
    page,
  }) => {
    await openEndedStage(page, "migrate", "logs");
    await expectAtEnd(logScroller(page));

    // A line keeps its spaces.
    await expect(logLines(page).first()).toHaveCSS("white-space", "pre");
    // The two spaces must match too.
    await logRegion(page)
      .getByRole("textbox", { name: "Search logs" })
      .fill("  tool: completed");
    const count = logRegion(page).locator(".pf-v6-c-badge");
    await expect(count).toHaveText(/^1 \/ \d+/);
    await expect(logScroller(page).locator(".pf-m-current")).toBeVisible();
    expect(await lastLogLine(page)).toBeLessThan(20_000);
    await logRegion(page).getByRole("button", { name: "Next" }).click();
    await expect(count).toHaveText(/^2 \/ \d+/);
  });

  test("download as a file with every line", async ({ page }) => {
    await openEndedStage(page, "validate", "logs");
    await expectAtEnd(logScroller(page));
    const lastLine = await lastLogLine(page);
    const downloading = page.waitForEvent("download");
    await logRegion(page).getByRole("button", { name: "Download" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/-agent\.log$/);
    const text = await fs.readFile(await download.path(), "utf-8");
    expect(text.trimEnd().split("\n")).toHaveLength(lastLine);
  });
});
