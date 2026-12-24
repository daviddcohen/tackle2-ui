/**
 * Every configuration page renders its heading, logs no error or warning and
 * shows no raw i18n key, undefined, NaN or [object Object].
 */
import {
  type Role,
  type Scenario,
  expect,
  expectHealthy,
  expectNoBrokenText,
  gotoWorld,
  hubRoutesOnly,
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

const WORLDS: { role: Role; scenario: Scenario }[] = [
  { role: "admin", scenario: "initial" },
  { role: "admin", scenario: "configured" },
  { role: "migrator", scenario: "configured" },
];

for (const { role, scenario } of WORLDS)
  test.describe(`${role} / ${scenario}`, () => {
    for (const { path, heading, adminOnly } of PAGES) {
      if (adminOnly && role !== "admin") continue;
      // An empty list has no detail pages.
      if (scenario === "initial" && /\/\d+/.test(path)) continue;
      test(`${path} renders cleanly`, async ({ page, diagnostics }) => {
        test.skip(
          hubRoutesOnly && path === "/providers",
          "the page is behind the providers capability"
        );
        await gotoWorld(page, path, { role, scenario });
        await expect(
          page.getByRole("heading", { level: 1, name: heading })
        ).toBeVisible();
        await expect(page.getByText("Loading...")).toHaveCount(0);
        await expectNoBrokenText(page.locator("main"));
        expectHealthy(diagnostics);
      });
    }
  });
