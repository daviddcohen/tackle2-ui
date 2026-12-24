/**
 * The skill page's Usage tab and form with every capability off: a skill is
 * attached to Agents and in skill collections only, and the migration plans
 * that get it are composed from the workflows, their Agents and those Agents'
 * collections, with no exclusions.
 *
 * The default suite (`MOCK=stub`) turns every proposed capability on. This
 * spec runs only against a mock dev server that serves the Hub's own routes
 * and no proposed one, which turns every proposed capability off:
 *
 *   PLAYWRIGHT_HUB_ROUTES_ONLY=true npm run test:e2e:mock -- \
 *     e2e/config-plane/skill-usage-hub-routes.spec.ts
 */
import type { Page } from "@playwright/test";

import {
  HUB_AGENTIC_API,
  type HubResource,
  attachedToFact,
  editSkill,
  expect,
  expectHealthy,
  hubRoutesOnly,
  main,
  openSkillUsage,
  openUsageDialog,
  pickMulti,
  planRowGroup,
  skillPicker,
  test,
  toast,
  usageHeading,
} from "../support";

test.skip(
  !hubRoutesOnly,
  "needs a mock that serves only the Hub's routes (see the header)"
);

// API compatibility checklist.
const CHECKLIST_ID = "13";
const TEST_RUNNER_ID = "4";

/** The proposed routes, and the inventory, which only they would need. */
const NOT_READ = [
  /^\/hub\/agentic\/(providers|migrationpaths|skillattachments|applicationmigrations)(\/|$)/,
  /^\/hub\/agentic\/skills\/[^/]+\/(workflows|attachments)$/,
  /^\/hub\/agentic\/workflows\/skills\/resolve$/,
  /^\/hub\/archetypes\/\d+\/(skills|targetprofiles)(\/|$)/,
  /^\/hub\/applications(\/|$)/,
];

/** Records every request to a route the page must not use. */
const recordUnservedRequests = (page: Page) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (NOT_READ.some((route) => route.test(pathname)))
      requests.push(`${request.method()} ${pathname}`);
  });
  return requests;
};

test("the Usage tab shows agents, collections and the composed plans", async ({
  page,
  diagnostics,
}) => {
  const unserved = recordUnservedRequests(page);
  await openSkillUsage(page, CHECKLIST_ID);

  await expect(usageHeading(page, "Attached to (2)")).toBeVisible();
  await expect(attachedToFact(page, "Agents").getByRole("link")).toHaveText([
    "Migration Proposal Agent",
    "Security Review Agent",
  ]);
  for (const term of ["Archetypes", "Target profiles", "Applications"])
    await expect(attachedToFact(page, term)).toHaveCount(0);
  await expect(usageHeading(page, "In skill collections (1)")).toBeVisible();

  const plans = await openUsageDialog(
    page,
    main(page).getByRole("button", { name: "View all 8", exact: true }),
    "Migration plans"
  );
  await expect(plans.locator("tbody")).toHaveCount(8);
  await expect(planRowGroup(plans, "Java lift and shift")).toContainText(
    "Agent: Migration Proposal Agent"
  );
  expect(unserved).toEqual([]);
  expectHealthy(diagnostics);
});

test("the form has agents and skill collections, and writes the agent", async ({
  page,
  diagnostics,
}) => {
  const unserved = recordUnservedRequests(page);
  await openSkillUsage(page, CHECKLIST_ID, { role: "admin" });
  const form = await editSkill(page);
  await expect(skillPicker(form, "Skill collections")).toBeEnabled();
  for (const label of ["Archetypes", "Target profiles", "Applications"])
    await expect(skillPicker(form, label)).toHaveCount(0);

  await pickMulti(page, "skill-agents", ["Test Runner"]);
  const written = page.waitForRequest(
    (request) =>
      request.method() === "PUT" &&
      new URL(request.url()).pathname ===
        `${HUB_AGENTIC_API}/agents/${TEST_RUNNER_ID}`
  );
  await form.getByRole("button", { name: "Save" }).click();
  const { spec } = (await written).postDataJSON() as HubResource<{
    skillCards?: { ref: string }[];
  }>;
  expect(spec.skillCards).toContainEqual({ ref: CHECKLIST_ID });
  await expect(toast(page, "Skill updated")).toBeVisible();
  await expect(usageHeading(page, "Attached to (3)")).toBeVisible();
  expect(unserved).toEqual([]);
  expectHealthy(diagnostics);
});
