/**
 * Smoke matrix: every configuration-plane page for each role/scenario
 * renders its heading, logs no console errors/warnings or page errors, and
 * shows no raw i18n keys / undefined / NaN / [object Object].
 */
import {
  type Role,
  type Scenario,
  expect,
  expectHealthy,
  expectNoBrokenText,
  expectVisibleAfterClock,
  gotoWorld,
  test,
} from "../support";

const PAGES: { path: string; heading: string | RegExp; adminOnly?: boolean }[] =
  [
    { path: "/models", heading: "Models", adminOnly: true },
    { path: "/providers", heading: "Model providers", adminOnly: true },
    { path: "/agents", heading: "Agents" },
    { path: "/agents/1", heading: "Migration Proposal Agent" },
    { path: "/agents/3?tab=runs", heading: "Build Validator" },
    { path: "/skills", heading: "Skills" },
    { path: "/skills/1", heading: "Spring Boot to Quarkus migration" },
    {
      path: "/skills/1?tab=usage",
      heading: "Spring Boot to Quarkus migration",
    },
    { path: "/skills/collections/1", heading: "Java modernization foundation" },
  ];

const MATRIX: { role: Role; scenarios: Scenario[] }[] = [
  {
    role: "admin",
    scenarios: ["initial", "partialConfiguration", "configured", "failed"],
  },
  { role: "architect", scenarios: ["initial", "configured"] },
  { role: "migrator", scenarios: ["configured"] },
];

for (const { role, scenarios } of MATRIX) {
  for (const scenario of scenarios) {
    test.describe(`${role} / ${scenario}`, () => {
      for (const { path, heading, adminOnly } of PAGES) {
        if (adminOnly && role !== "admin") continue;
        // detail pages are reached from lists; with an empty list (initial) skip them
        if (scenario === "initial" && /\/\d+/.test(path)) continue;
        test(`${path} renders cleanly`, async ({ page, diagnostics }) => {
          await gotoWorld(page, path, { role: role, scenario: scenario });
          await expect(
            page.getByRole("heading", { level: 1, name: heading })
          ).toBeVisible();
          // let list queries settle (table body or empty state)
          await expect(page.getByText("Loading...")).toHaveCount(0);
          await expectNoBrokenText(page.locator("main"));
          expectHealthy(diagnostics);
        });
      }
    });
  }
}

test.describe("initial scenario consistency", () => {
  // Regression guard: mock GET /agents, /skills, /skill-collections return [] for 'initial' but GET /agents/:id, /skills/:id, /skill-collections/:id still return fixtures
  test("detail endpoints agree with the empty lists in the initial scenario", async ({
    page,
  }) => {
    await page.clock.install();
    await gotoWorld(page, "/agents/1", {
      role: "architect",
      scenario: "initial",
    });
    // The detail endpoint now 404s like the empty list implies; the page shows its
    // not-found state (copy is owned by the page) instead of the fixture agent.
    await expectVisibleAfterClock(
      page,
      page.getByText(/No Agents yet|not found/i).first()
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Migration Proposal Agent" })
    ).toHaveCount(0);
  });
});
