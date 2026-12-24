/* global process, require, module */
/**
 * Playwright specs for the agentic UI against the in-page mock API
 * (MOCK=stub), in ./e2e. The suite against a real Hub is Cypress (./cypress);
 * these specs cover the agentic pages and flows.
 *
 *   npm run test:e2e:mock
 *
 * starts its own mock-backed dev server on port 9020 (or reuses one already
 * running there), so it never takes over a developer's dev server on 9000.
 * PLAYWRIGHT_PORT picks another port, so runs on one machine do not reuse
 * each other's server:
 *
 *   PLAYWRIGHT_PORT=7774 npm run test:e2e:mock
 *
 * In CI, PLAYWRIGHT_BASE_URL is required.
 * To test another server, point PLAYWRIGHT_BASE_URL at it:
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:7013 npm run test:e2e:mock
 *
 * PLAYWRIGHT_HUB_ROUTES_ONLY=true starts the server with the Hub's own routes
 * and no proposed one, so every proposed capability is off, on port 9021. It
 * never reuses a server, which could be one that serves them all.
 * e2e/README.md names the specs written for it:
 *
 *   PLAYWRIGHT_HUB_ROUTES_ONLY=true npm run test:e2e:mock -- <specs>
 *
 * PLAYWRIGHT_ALL_BROWSERS=true adds Firefox and WebKit projects that run the
 * @smoke tests only (the full suite runs in Chromium):
 *
 *   PLAYWRIGHT_ALL_BROWSERS=true npm run test:e2e:mock -- --grep @smoke
 */
const { defineConfig, devices } = require("@playwright/test");

const hubRoutesOnly = process.env.PLAYWRIGHT_HUB_ROUTES_ONLY === "true";
// Every stub group but `agentic-proposed` (client/src/mocks/stub-new-work).
const MOCK = hubRoutesOnly
  ? "stub=agentic,applications,archetypes,assessments,questionnaires,stakeholders,platforms,dev-support"
  : "stub";
const DEFAULT_PORT = Number(
  process.env.PLAYWRIGHT_PORT ?? (hubRoutesOnly ? 9021 : 9020)
);
const baseURL =
  process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${DEFAULT_PORT}`;
const allBrowsers = process.env.PLAYWRIGHT_ALL_BROWSERS === "true";
const useExternalServer = process.env.PLAYWRIGHT_BASE_URL != null;
if (process.env.CI && !useExternalServer) {
  throw new Error(
    "Set PLAYWRIGHT_BASE_URL in CI: the suite does not start its own server there."
  );
}

module.exports = defineConfig({
  testDir: "./e2e",
  timeout: 30000,
  expect: { timeout: 8000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "line" : "list",
  outputDir: "./test-results/playwright",
  use: {
    baseURL,
    headless: true,
    // Specs are written against a desktop layout (filter toolbars expanded).
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: useExternalServer
    ? undefined
    : {
        command: `MOCK=${MOCK} AUTH_REQUIRED=false npm run start:dev -w client -- --port ${DEFAULT_PORT} --host 127.0.0.1`,
        url: baseURL,
        reuseExistingServer: !hubRoutesOnly,
        timeout: 180000,
      },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    ...(allBrowsers
      ? [
          ["firefox", "Desktop Firefox"],
          ["webkit", "Desktop Safari"],
        ].map(([name, device]) => ({
          name,
          grep: /@smoke/,
          use: { ...devices[device], viewport: { width: 1440, height: 900 } },
        }))
      : []),
  ],
});
