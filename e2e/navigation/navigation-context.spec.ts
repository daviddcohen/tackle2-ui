/**
 * Navigation context journeys: trails survive reload, Back/Forward, tab and
 * table state changes, reloads into another mock world and viewport sizes, and
 * what a new tab shows. A trail is history state that in-app navigation sets
 * (`client/src/app/hooks/useBreadcrumbs.ts`), so a pasted URL or a new tab
 * shows the page's default trail.
 */
import type { Page } from "@playwright/test";

import {
  afterClock,
  breadcrumb,
  currentCrumb,
  expect,
  expectVisibleWithinClock,
  fixtureGraph,
  gotoWorld,
  main,
  mainHeading,
  pickRunTargetProfile,
  setMockFlags,
  setWorld,
  sidebar,
  test,
} from "../support";

const state = { scenario: "completed", stage: 4 } as const;

/** Opens `path` in the world every test here starts in. */
const openView = (page: Page, path: string) => gotoWorld(page, path, state);

const crumbItems = (page: Page) => breadcrumb(page).getByRole("listitem");
const crumbTitles = async (page: Page) =>
  (await crumbItems(page).allTextContents()).map((text) => text.trim());
const usageTab = (page: Page) => page.getByRole("tab", { name: /^Usage/ });
/**
 * Every Run #1 stage group that gets this skill links it. It is attached to
 * an archetype and a target profile, so its Usage tab links both.
 */
const skill = "API compatibility checklist";

test("deep application, run, skill and association journeys retain tabs, survive reload and truncate cycles", async ({
  page,
}) => {
  await openView(page, "/applications/1?tab=plan-runs");
  await page.locator(`main a[href^="/plan-runs/"]`).first().click();
  await expect(page).toHaveURL(/\/plan-runs\/[^/?]+(\?|$)/);
  const runURL = page.url();
  // A skill shows in each Skills by stage group that gets it: open the first.
  await page
    .getByRole("grid", { name: "Skills by stage", exact: true })
    .getByRole("link", { name: skill })
    .first()
    .click();
  await usageTab(page).click();
  await expect(page).toHaveURL(/tab=usage/);
  const skillURL = page.url();
  await expect(crumbItems(page)).toHaveCount(4);
  const skillTitles = await crumbTitles(page);
  // The archetype drawer's title is the leaf: its trail lists ancestors only.
  await page.locator(`main a[href^="/archetypes?"]`).first().click();
  await expect(crumbItems(page)).toHaveCount(4);
  await page.reload();
  await expect(crumbItems(page)).toHaveCount(4);
  await breadcrumb(page)
    .getByRole("link", { name: skillTitles.at(-1), exact: true })
    .click();
  await expect(page).toHaveURL(skillURL);
  await expect(usageTab(page)).toHaveAttribute("aria-selected", "true");
  // Target profiles keep their owning archetype before the leaf.
  await page.locator('main a[href*="/target-profiles"]').first().click();
  await expect(crumbItems(page)).toHaveCount(6);
  await expect(page.locator("tr:focus")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(skillURL);
  await page.locator(`main a[href^="/migration-plans/"]`).first().click();
  await expect(crumbItems(page)).toHaveCount(5);
  await breadcrumb(page)
    .getByRole("link", { name: skillTitles[2], exact: true })
    .click();
  await expect(page).toHaveURL(runURL);
  await expect(crumbItems(page)).toHaveCount(3);
  expect(await crumbTitles(page)).toEqual(skillTitles.slice(0, 3));
  await page.goBack();
  await expect(crumbItems(page)).toHaveCount(5);
  await page.goForward();
  await expect(page).toHaveURL(runURL);
});

test("tabs, table filters, reloads and sidebar navigation have explicit context behavior", async ({
  page,
}) => {
  await openView(page, "/agents");
  const nameFilter = page.getByRole("searchbox", {
    name: "Name filter",
    exact: true,
  });
  await nameFilter.fill("Code Migrator");
  await nameFilter.press("Enter");
  // The row's skills summary and plan count also open the agent.
  const agentLinks = page
    .locator("main")
    .getByRole("link", { name: "Code Migrator", exact: true });
  await expect(agentLinks).toHaveCount(1);
  const listURL = page.url();
  await agentLinks.click();
  await page.getByRole("tab", { name: "Runs", exact: true }).click();
  await expect(page).toHaveURL(/tab=runs/);
  await page.locator('main a[href*="/stages/"]').first().click();
  // The stage's own trail (Plan runs > run > stage) has three crumbs too:
  // the agent crumb tells the two apart.
  const agentCrumb = breadcrumb(page).getByRole("link", {
    name: "Code Migrator",
    exact: true,
  });
  await expect(crumbItems(page)).toHaveCount(3);
  await expect(agentCrumb).toBeVisible();
  // That stage is in a run on several applications: once its agent runs
  // load, the page writes the default application to the URL with a history
  // replace. Chromium drops the history state of a reload that overlaps such
  // a write, so the reload waits for it.
  await expect(page).toHaveURL(/[?&]application=\d+/);
  // The trail lives in history state, so a reload (here into another mock
  // world) keeps it.
  await setWorld(page, { ...state, scenario: "failed" });
  await page.reload();
  await expect(crumbItems(page)).toHaveCount(3);
  await expect(agentCrumb).toBeVisible();
  await agentCrumb.click();
  await expect(
    page.getByRole("tab", { name: "Runs", exact: true })
  ).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/tab=runs/);
  await breadcrumb(page)
    .getByRole("link", { name: "Agents", exact: true })
    .click();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("agents:filters") ===
      new URL(listURL).searchParams.get("agents:filters")
  );
  await expect(agentLinks).toHaveCount(1);
  await sidebar(page)
    .getByRole("link", { name: "Skills", exact: true })
    .click();
  await page.locator(`main a[href^="/skills/"]`).first().click();
  await expect(crumbItems(page)).toHaveCount(2);
  await expect(
    breadcrumb(page).getByRole("link", { name: "Skills", exact: true })
  ).toBeVisible();
});

test("returning through an Agent association restores the saved runs tab and truncates the cycle", async ({
  page,
}) => {
  // Java Code Migrator runs the Migrate stage of Run #1 and has
  // Incremental transformation workflow (14) attached.
  await openView(page, "/agents/9?tab=runs");
  await page.locator(`main a[href^="/plan-runs/1/stages/2"]`).click();
  // The stage page reaches skills through its run (the run's Skills section).
  await page.locator(`main a[href="/plan-runs/1"]`).click();
  await page.locator(`main a[href="/skills/14"]`).first().click();
  await usageTab(page).click();
  await page
    .getByRole("tabpanel")
    .locator(`a[href^="/agents/9"]`)
    // The "Attached to" label; the plans table links the agent too.
    .first()
    .click();
  await expect(crumbItems(page)).toHaveCount(2);
  await expect(
    page.getByRole("tab", { name: "Runs", exact: true })
  ).toHaveAttribute("aria-selected", "true");
  await expect(currentCrumb(page)).toHaveText("Java Code Migrator");
});

test("every Agents list Skills link preserves the list context", async ({
  page,
}) => {
  await openView(page, "/agents");
  const graph = await fixtureGraph(page);
  let onList = true;
  for (const agent of graph.agents) {
    const collections = agent.skillCollections ?? [];
    if (agent.skills.length === 0 && collections.length === 0) continue;
    // Back to the list through its crumb, not with a full page load per
    // agent: the loop then stays well inside the test timeout on a busy
    // machine.
    if (!onList)
      await breadcrumb(page)
        .getByRole("link", { name: "Agents", exact: true })
        .click();
    const row = page.getByRole("row").filter({
      has: page.getByRole("link", { name: agent.name, exact: true }),
    });
    // One skill and no collection is the skill itself; otherwise the
    // summary opens the agent, whose Details tab lists them.
    const single = agent.skills.length === 1 && collections.length === 0;
    await (
      single
        ? // A plan can share the skill's name: pick the skill's own link.
          row.locator(`a[href^="/skills/${agent.skills[0].id}"]`)
        : row.getByRole("link", { name: /^\d+ (skill|collection)/ })
    ).click();
    await expect(currentCrumb(page)).toHaveText(
      single ? agent.skills[0].name : agent.name
    );
    await expect(
      breadcrumb(page).getByRole("link", { name: "Agents", exact: true })
    ).toBeVisible();
    onList = false;
  }
});

test("selected Archetype drawers survive pagination and filtering without losing the originating Skill", async ({
  page,
}) => {
  // The trail comes from in-app navigation: the skill's Usage tab links the
  // archetype it is attached to.
  await openView(page, "/skills/11?tab=usage");
  await main(page)
    .locator(`a[href^="/archetypes?"]`)
    .filter({ hasText: "Java EE Application" })
    .first()
    .click();
  // The table writes its view to the URL once it has loaded.
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("ar:activeItem") === "1" &&
      url.searchParams.get("ar:itemsPerPage") != null
  );
  // The trail belongs to the history entry: show two archetypes per page in
  // this entry and reload, keeping its state.
  await page.evaluate(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("ar:itemsPerPage", "2");
    url.searchParams.set("ar:pageNumber", "1");
    window.history.replaceState(window.history.state, "", url);
  });
  await page.reload();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("ar:itemsPerPage") === "2"
  );
  const drawerHeading = page
    .locator("#page-drawer-content")
    .getByRole("heading", { name: "Java EE Application", exact: true });
  // The drawer title is the leaf; the trail above it ends at the skill.
  await expect(drawerHeading).toBeVisible();
  await expect(currentCrumb(page)).toHaveCount(0);
  // The drawer moves focus to its title once it has opened: move focus to
  // the pagination after that, or the title takes it back.
  await expect(drawerHeading).toBeFocused();
  const nextPage = page
    .getByRole("button", { name: "Go to next page", exact: true })
    .first();
  await nextPage.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("ar:pageNumber") === "2"
  );
  await expect(drawerHeading).toBeVisible();
  const nameFilter = page.getByRole("searchbox", {
    name: "Name filter",
    exact: true,
  });
  await nameFilter.fill("Node.js");
  await nameFilter.press("Enter");
  await expect(drawerHeading).toBeVisible();
  await expect(
    breadcrumb(page).getByRole("link", {
      name: "Platform security baseline",
      exact: true,
    })
  ).toBeVisible();
});

test("launching a migration returns to Inventory from the new run's trail", async ({
  page,
}) => {
  await gotoWorld(page, "/applications", { scenario: "configured" });
  const row = page.getByRole("row").filter({
    has: page.getByRole("link", { name: "Customer Management", exact: true }),
  });
  await row.getByRole("button", { name: "Row actions", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "Run migration plan", exact: true })
    .click();
  // Two of its target profiles have a migration plan: pick one.
  await pickRunTargetProfile(
    page,
    page.getByRole("dialog"),
    "Customer Management",
    "Quarkus 3.x"
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Run on 1 application", exact: true })
    .click();
  await expect(page).toHaveURL((url) =>
    /^\/plan-runs\/[^/]+$/.test(url.pathname)
  );
  await breadcrumb(page)
    .getByRole("link", { name: "Application inventory", exact: true })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/applications");
});

test("an unavailable associated entity retains breadcrumbs back to the originating view", async ({
  page,
}) => {
  await openView(page, "/skills/2?tab=usage");
  const applicationLink = page
    .locator(`main a[href^="/applications/"]`)
    .first();
  const applicationName = await applicationLink.innerText();
  await applicationLink.click();
  await expect(
    page.getByRole("heading", { name: applicationName, exact: true })
  ).toBeVisible();
  // Reload with every mocked read failing: the trail lives in history state.
  await setWorld(page, { ...state, apiError: true });
  await page.clock.install();
  await page.reload();
  // React Query retries before the page says the read failed.
  const unavailable = page.getByText("Unable to connect");
  await expect
    .poll(afterClock(page, 2, () => unavailable.isVisible()))
    .toBe(true);
  const skillCrumb = breadcrumb(page).getByRole("link", {
    name: "EJB to CDI conversion patterns",
    exact: true,
  });
  await expect(skillCrumb).toBeVisible();
  await skillCrumb.click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/skills/2" && url.searchParams.get("tab") === "usage"
  );
});

test("Archetype application counts apply their filter when Inventory is an ancestor", async ({
  page,
}) => {
  await openView(page, "/applications");
  await page.locator(`main a[href="/applications/1"]`).click();
  await page.getByRole("tab", { name: "Skills", exact: true }).click();
  // Reach the archetype through one of its attached skills.
  await page
    .getByRole("region", { name: /^Archetype skills/ })
    .getByRole("link", { name: "Platform security baseline" })
    .click();
  await usageTab(page).click();
  await page.locator(`main a[href^="/archetypes?"]`).first().click();
  // Archetype links from a skills surface open the drawer on Details.
  await expect(
    page
      .locator("#page-drawer-content")
      .getByRole("tab", { name: "Details", exact: true })
  ).toHaveAttribute("aria-selected", "true");
  await page
    .locator("#page-drawer-content")
    .getByRole("tabpanel", { name: "Details", exact: true })
    .getByRole("link", { name: /^\d+ applications?$/ })
    .click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/applications" &&
      url.searchParams.get("filters")?.includes("Java EE Application") === true
  );
  await expect(
    page.getByRole("button", { name: "Close Java EE Application", exact: true })
  ).toBeVisible();
  await expect(breadcrumb(page)).toHaveCount(0);
});

test("The applications count applies the Plan filter when returning to an ancestor inventory", async ({
  page,
}) => {
  await openView(page, "/applications");
  await page.locator(`main a[href="/applications/1"]`).first().click();
  await page.getByRole("tab", { name: "Plan runs", exact: true }).click();
  await page.locator(`main a[href^="/migration-plans/1"]`).first().click();
  await main(page)
    .locator("dl")
    .getByRole("link", { name: /^\d+ applications?$/ })
    .click();
  // The inventory is filtered to the applications whose migration uses the
  // Plan, the same set the link counts.
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/applications" &&
      url.searchParams.get("filters")?.includes("migrationPlan") === true
  );
  await expect(
    page.getByRole("button", { name: "Close Java EE to Quarkus", exact: true })
  ).toBeVisible();
});

for (const [name, viewport] of [
  ["desktop", { width: 1440, height: 900 }],
  ["tablet", { width: 768, height: 1024 }],
  ["mobile", { width: 375, height: 812 }],
] as const) {
  test(`deep breadcrumbs remain visible and keyboard accessible at ${name} size`, async ({
    page,
  }) => {
    const expectInViewport = async () => {
      const bounds = await breadcrumb(page).boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
      for (const link of await breadcrumb(page).getByRole("link").all()) {
        await expect(link).toBeVisible();
        await link.click({ trial: true });
      }
    };
    await page.setViewportSize(viewport);
    await openView(page, "/applications/1?tab=plan-runs");
    await page.locator(`main a[href^="/plan-runs/"]`).first().click();
    await page
      .getByRole("grid", { name: "Skills by stage", exact: true })
      .getByRole("link", { name: skill })
      .first()
      .click();
    await usageTab(page).click();
    await page.locator(`main a[href^="/migration-plans/"]`).first().click();
    await expect(crumbItems(page)).toHaveCount(5);
    await expect(currentCrumb(page)).toHaveCount(1);
    await expectInViewport();
    const parent = breadcrumb(page).getByRole("link").last();
    await parent.focus();
    await expect(parent).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(usageTab(page)).toHaveAttribute("aria-selected", "true");
    await expect(crumbItems(page)).toHaveCount(4);
    // The drawer trail lists ancestors only; the target profiles trail adds
    // the owning archetype before its leaf. Both end at the skill.
    for (const [selector, crumbs] of [
      [`main a[href^="/archetypes?"]`, 4],
      ['main a[href*="/target-profiles"]', 6],
    ] as const) {
      await page.locator(selector).first().click();
      await expect(crumbItems(page)).toHaveCount(crumbs);
      await expectInViewport();
      if (selector.includes("target-profiles"))
        await expect(page.locator("tr:focus")).toBeVisible();
      await breadcrumb(page)
        .getByRole("link", {
          name: skill,
          exact: true,
        })
        .click();
      await expect(usageTab(page)).toHaveAttribute("aria-selected", "true");
    }
  });
}

test("cold links use the canonical hierarchy and a new tab has its own history", async ({
  page,
  context,
}) => {
  // A pasted URL with a legacy origin parameter shows the canonical trail.
  await openView(page, "/plan-runs/1/stages/2?fromAgent=2");
  await expect(
    breadcrumb(page).getByRole("link", { name: /Run #1/ })
  ).toBeVisible();
  await expect(
    breadcrumb(page).getByRole("link", { name: "Code Migrator", exact: true })
  ).toHaveCount(0);
  // The stage page reaches skills through its run (its status line's link).
  await main(page)
    .getByText(/^Stage \d+ of \d+ in /)
    .getByRole("link", { name: /^Run #1/ })
    .click();
  await page.locator(`main a[href^="/skills/"]`).first().click();
  await expect(crumbItems(page)).toHaveCount(3);
  const href = page.url();
  const newTab = await context.newPage();
  await newTab.goto(href);
  await expect(crumbItems(newTab)).toHaveCount(2);
  await expect(
    breadcrumb(newTab).getByRole("link", { name: "Skills", exact: true })
  ).toBeVisible();
  await openView(newTab, "/archetypes/1/target-profiles#target-profile-11");
  await expect(crumbItems(newTab)).toHaveCount(3);
  await expect(currentCrumb(newTab)).toHaveText("Target profiles");
  await newTab.close();
});

test("application details handle delayed, failed and missing entity reads without a broken page", async ({
  page,
}) => {
  // The fake clock moves the apiError retries.
  await page.clock.install();
  await openView(page, "/applications/999999");
  // A missing application (404) is "not found", not an API error, with the
  // way back to the inventory (the shared detail states).
  await expect(mainHeading(page)).toHaveText("Application not found");
  await expect(
    page.getByRole("button", { name: "Back to application inventory" })
  ).toBeVisible();
  await gotoWorld(page, "/applications/1", { apiError: true });
  await expect
    .poll(
      afterClock(page, 2, () => page.getByText("Unable to connect").isVisible())
    )
    .toBe(true);
  await expect(page.getByText(/not found/i)).toHaveCount(0);
  await gotoWorld(page, "/applications/1", { loading: true });
  // The shared loading page: the trail with the noun, no title yet.
  await expect(currentCrumb(page)).toHaveText("Application");
  await expect(
    page.getByRole("main").getByRole("heading", { level: 1 })
  ).toHaveCount(0);
  // The loading flag delays every response. The mock service worker waits
  // it out, so the page's fake clock cannot shorten it.
  await expect(
    page.getByRole("heading", { name: "Customer Management", exact: true })
  ).toBeVisible({ timeout: 20_000 });
});

test("a failed refresh of a loaded application is said first in the open tab", async ({
  page,
}) => {
  // The fake clock moves the next poll (5 s) and its retries.
  await page.clock.install();
  await gotoWorld(page, "/applications");
  const { applications } = await fixtureGraph(page);
  const application = applications[0];
  await gotoWorld(page, `/applications/${application.id}`, {
    params: { tab: "plan-runs" },
  });
  await expect(mainHeading(page)).toHaveText(application.name);
  // The mock reads its apiError flag on every request.
  await setMockFlags(page, { apiError: true });
  const panel = main(page).getByRole("tabpanel");
  const panelAlert = panel.getByRole("heading", {
    name: "Danger alert: Error loading application",
  });
  // The next poll (at most 5 s) fails, then its three retries (1 + 2 + 4 s).
  await expectVisibleWithinClock(page, panelAlert, 20);
  // The page keeps its header and tabs; the alert is tab content.
  await expect(mainHeading(page)).toHaveText(application.name);
  await expect(main(page).getByRole("tablist")).toBeVisible();
  await expect(
    main(page).getByRole("heading", {
      name: "Danger alert: Error loading application",
    })
  ).toHaveCount(1);
});
