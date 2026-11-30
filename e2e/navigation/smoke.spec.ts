/**
 * The cross-browser smoke set (`@smoke`): the shell, the `?mockWorld=` link a
 * person uses to choose a world, one list, one plan, one run, and the files
 * the app serves as they are. `PLAYWRIGHT_ALL_BROWSERS=true` runs these in
 * Firefox and WebKit too (see e2e/README.md).
 */
import type { Page } from "@playwright/test";

import {
  type HubResource,
  afterClock,
  approveButton,
  breadcrumb,
  expect,
  expectNoBrokenText,
  gotoWorld,
  hubAgenticGet,
  hubAgenticRequest,
  main,
  mainHeading,
  test,
} from "../support";

const smoke = { tag: "@smoke" };

type SkillCard = HubResource<{ displayName?: string }>;

test.describe("smoke", smoke, () => {
  test("a ?mockWorld= link opens the world it names, keeps other parameters and survives a reload", async ({
    page,
    pageErrors,
  }) => {
    await page.goto("/plan-runs/1?mockWorld=actionRequired&mockStage=3&keep=1");
    await expect(mainHeading(page)).toHaveText(/^Run #1/);
    await expect(approveButton(page)).toBeVisible();
    // The mock reads the world parameters once and removes them.
    await expect(page).toHaveURL(/\/plan-runs\/1\?keep=1$/);
    await page.reload();
    await expect(mainHeading(page)).toHaveText(/^Run #1/);
    await expect(approveButton(page)).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("a ?mockWorld=apiError link shows the failed reads", async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto("/plan-runs?mockWorld=apiError");
    await expect(mainHeading(page)).toHaveText("Plan runs");
    // React Query retries the 503s before the page says so.
    await expect
      .poll(
        afterClock(page, 2, () =>
          page.getByText("Unable to connect").isVisible()
        )
      )
      .toBe(true);
  });

  test("the shell is translated and the app requests nothing from other origins", async ({
    page,
    baseURL,
  }) => {
    const origin = new URL(baseURL!).origin;
    const outside: string[] = [];
    const locales: Promise<number>[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol !== "http:" && url.protocol !== "https:") return;
      if (url.origin !== origin) outside.push(request.url());
      if (url.pathname.includes("/locales/"))
        locales.push(
          request.response().then((response) => response?.status() ?? 0)
        );
    });
    await gotoWorld(page, "/applications");
    await expect(mainHeading(page)).toHaveText("Application inventory");
    await page.waitForLoadState("networkidle");
    await expectNoBrokenText(page.locator("body"));
    // The translations may come from the HTTP cache; when fetched, they load.
    for (const status of await Promise.all(locales))
      expect([200, 304]).toContain(status);
    expect(outside).toEqual([]);
  });

  test("a list filter is kept in the URL and survives a reload", async ({
    page,
  }) => {
    await gotoWorld(page, "/agents");
    const nameFilter = page.getByRole("searchbox", {
      name: "Name filter",
      exact: true,
    });
    await nameFilter.fill("Code Migrator");
    await nameFilter.press("Enter");
    const rows = main(page).getByRole("link", {
      name: "Code Migrator",
      exact: true,
    });
    await expect(rows).toHaveCount(1);
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === "/agents" && url.searchParams.has("agents:filters")
    );
    await page.reload();
    await expect(rows).toHaveCount(1);
  });

  test("a plan opens and its trail returns to the plans list", async ({
    page,
    pageErrors,
  }) => {
    await gotoWorld(page, "/migration-plans/1");
    await expect(mainHeading(page)).toBeVisible();
    await expect(
      main(page)
        .locator("dl")
        .getByRole("link", { name: /^\d+ applications?$/ })
    ).toBeVisible();
    await breadcrumb(page)
      .getByRole("link", { name: "Migration plans", exact: true })
      .click();
    await expect(mainHeading(page)).toHaveText("Migration plans");
    expect(pageErrors).toEqual([]);
  });

  test("a deep link with a tab opens that tab", async ({
    page,
    pageErrors,
  }) => {
    await gotoWorld(page, "/skills/2", { params: { tab: "usage" } });
    await expect(mainHeading(page)).toHaveText(
      "EJB to CDI conversion patterns"
    );
    await expect(page.getByRole("tab", { name: /^Usage/ })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(pageErrors).toEqual([]);
  });

  test("a reload resets the mock data", async ({ page }) => {
    const original = "EJB to CDI conversion patterns";
    const skillName = async () =>
      (await hubAgenticGet<SkillCard>(page, "/skills/2")).spec.displayName;
    await gotoWorld(page, "/skills/2");
    await expect(mainHeading(page)).toHaveText(original);
    const skill = await hubAgenticGet<SkillCard>(page, "/skills/2");
    const renamed = await hubAgenticRequest(page, "PUT", "/skills/2", {
      metadata: skill.metadata,
      spec: { ...skill.spec, displayName: "Renamed before reload" },
    });
    expect(renamed.status).toBe(204);
    expect(await skillName()).toBe("Renamed before reload");
    await page.reload();
    await expect(mainHeading(page)).toHaveText(original);
    expect(await skillName()).toBe(original);
  });

  test.describe("template downloads are served as files", () => {
    const expectFile = async (page: Page, href: string) => {
      const response = await page.request.get(href);
      expect(response.ok(), href).toBe(true);
      expect((await response.text()).trimStart()).not.toMatch(/^<!DOCTYPE/i);
    };

    test("application import CSV template", async ({ page }) => {
      await gotoWorld(page, "/applications/application-imports", {
        role: "admin",
      });
      await page
        .getByRole("button", { name: "Table toolbar actions kebab toggle" })
        .click();
      const link = page.locator(
        'a[download][href$="template_application_import.csv"]'
      );
      await expect(link).toBeVisible();
      await expectFile(
        page,
        await link.evaluate((a) => (a as HTMLAnchorElement).href)
      );
    });

    test("questionnaire YAML template", async ({ page }) => {
      await gotoWorld(page, "/assessment", { role: "admin" });
      const link = page.locator("#download-yaml-template");
      await expect(link).toBeVisible();
      await expectFile(
        page,
        await link.evaluate((a) => (a as HTMLAnchorElement).href)
      );
    });
  });
});
