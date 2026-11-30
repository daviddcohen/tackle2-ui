/**
 * Exhaustive link sweep: on every list and detail view of the fixture graph,
 * every rendered entity link must
 *  - open the entity it names (current crumb === link text; the archetype
 *    drawer's title is its leaf, and a target profile is the selected row of
 *    the "Target profiles" page),
 *  - extend the source view's trail by exactly one crumb (plus the owning
 *    archetype before a target profiles leaf), and
 *  - return to the exact source view (URL and trail) from the parent crumb.
 *
 * One test per entity group so failures point at a surface and the groups run
 * in parallel, each under its 5 minute limit. This is the slowest spec of
 * the suite (from 15 seconds for collections to about 3.5 minutes for the
 * stage pages, about 4.5 minutes for the spec with 4 workers); it replaces
 * many hand-written "link X goes to Y" checks.
 */
import type { Page } from "@playwright/test";

import {
  type FixtureGraph,
  type Named,
  breadcrumb,
  breadcrumbTitles,
  currentCrumb,
  expect,
  fixtureGraph,
  gotoWorld,
  mainHeading,
  test,
} from "../support";

const state = { scenario: "completed", stage: 4 } as const;

const ready = async (page: Page) => {
  await expect(mainHeading(page)).toBeVisible();
  await expect(page.locator("#react-refresh-overlay")).toHaveCount(0);
};

const drawerTitle = (page: Page) => page.locator("#page-drawer-content h2");

const isArchetypeDrawer = (url: URL) =>
  url.pathname === "/archetypes" && url.searchParams.has("ar:activeItem");

/**
 * The view's trail, leaf included. The archetype drawer's title is its leaf
 * and its breadcrumb lists ancestors only, omitted when the only ancestor is
 * the Archetypes list behind it.
 */
const trailTitles = async (page: Page) => {
  const titles = await breadcrumbTitles(page);
  if (!isArchetypeDrawer(new URL(page.url()))) return titles;
  await expect(drawerTitle(page)).toBeVisible();
  return [
    ...(titles.length ? titles : ["Archetypes"]),
    (await drawerTitle(page).innerText()).trim(),
  ];
};

const internalEntity =
  /^\/(agents|migration-plans|plan-runs|skills|applications|archetypes)(?:\/(?:\d+|collections)(?:\/\d+|\/stages\/\d+|\/target-profiles)?)*(?:[?#]|$)/;

const GROUPS = [
  "lists",
  "skills",
  "collections",
  "agents",
  "plans",
  "runs",
  "stages",
  "applications",
  "archetypes",
] as const;
type Group = (typeof GROUPS)[number];

const surfaces = (graph: FixtureGraph, group: Group): string[] => {
  switch (group) {
    case "lists":
      return [
        "/applications?itemsPerPage=100&pageNumber=1",
        "/agents",
        "/migration-plans",
        "/plan-runs",
        "/skills?skills:itemsPerPage=100&skills:pageNumber=1",
        "/skills?tab=collections",
      ];
    case "skills":
      return graph.skills.flatMap((skill) => [
        `/skills/${skill.id}`,
        `/skills/${skill.id}?tab=usage`,
      ]);
    case "collections":
      return graph.collections.map(
        (collection) => `/skills/collections/${collection.id}`
      );
    case "agents":
      return graph.agents.flatMap((agent) => [
        `/agents/${agent.id}`,
        `/agents/${agent.id}?tab=runs`,
      ]);
    case "plans":
      return graph.plans.flatMap((plan) => [
        `/migration-plans/${plan.id}`,
        `/migration-plans/${plan.id}?tab=runs`,
      ]);
    case "runs":
      return graph.runs.map((run) => `/plan-runs/${run.id}`);
    // Stage pages are their own group: each lists its Skills section's
    // links too, which kept one "runs" group over its time limit.
    case "stages":
      return graph.runs.flatMap((run) =>
        run.stageRuns.map(
          (stage) => `/plan-runs/${run.id}/stages/${stage.stageId}`
        )
      );
    case "applications":
      return graph.applications.flatMap((application) => [
        `/applications/${application.id}`,
        `/applications/${application.id}?tab=skills`,
        `/applications/${application.id}?tab=plan-runs`,
      ]);
    case "archetypes":
      return graph.archetypes.flatMap((archetype) => [
        // Details, Target profiles, Review.
        ...[0, 1, 2].map(
          (tab) => `/archetypes?ar:activeItem=${archetype.id}&ar:tab=${tab}`
        ),
        `/archetypes/${archetype.id}/target-profiles`,
        ...(archetype.profiles ?? []).map(
          (profile) =>
            `/archetypes/${archetype.id}/target-profiles#target-profile-${profile.id}`
        ),
      ]);
  }
};

/** Name of the entity an href points at, when it identifies one. */
const expectedName = (graph: FixtureGraph, href: string) => {
  const url = new URL(href, "http://e2e.invalid");
  const path = url.pathname;
  if (path === "/archetypes" && url.searchParams.has("ar:activeItem"))
    return graph.archetypes.find(
      (archetype) => `${archetype.id}` === url.searchParams.get("ar:activeItem")
    )?.name;
  if (/\/target-profiles$/.test(path) && url.hash)
    return graph.archetypes
      .flatMap((archetype) => archetype.profiles ?? [])
      .find((profile) => `#target-profile-${profile.id}` === url.hash)?.name;
  const stage = /\/plan-runs\/(\d+)\/stages\/(\d+)$/.exec(path);
  if (stage != null) {
    const run = graph.runs.find((candidate) => `${candidate.id}` === stage[1]);
    return graph.plans
      .find((plan) => plan.id === run?.planId)
      ?.stages.find((candidate) => `${candidate.id}` === stage[2])?.name;
  }
  const routes: [string, Named[]][] = [
    ["/agents", graph.agents],
    ["/migration-plans", graph.plans],
    ["/plan-runs", graph.runs],
    ["/skills/collections", graph.collections],
    ["/skills", graph.skills],
    ["/applications", graph.applications],
  ];
  for (const [prefix, entities] of routes)
    if (new RegExp(`^${prefix}/\\d+$`).test(path))
      return entities.find((entity) => `${entity.id}` === path.split("/").pop())
        ?.name;
  return undefined;
};

for (const group of GROUPS) {
  test(`every ${group} entity link opens the named entity and keeps its source trail`, async ({
    page,
    pageErrors,
  }, testInfo) => {
    test.setTimeout(300_000);
    await gotoWorld(page, "/plan-runs", state);
    await ready(page);
    const graph = await fixtureGraph(page);
    const sources = surfaces(graph, group);
    let checked = 0;
    for (const source of sources) {
      await gotoWorld(page, source, state);
      await ready(page);
      // Entity tables come from in-page mocks; let every query settle.
      await page.waitForLoadState("networkidle");
      // An archetype drawer is read once it shows the archetype its URL
      // names, so its trail and links are that archetype's.
      const drawerArchetype = isArchetypeDrawer(new URL(page.url()))
        ? expectedName(graph, source)
        : undefined;
      if (drawerArchetype != null) {
        await expect(drawerTitle(page)).toHaveText(drawerArchetype);
      }
      const sourceURL = page.url();
      const sourceTitles = await trailTitles(page);
      const sourceTitle =
        sourceTitles.at(-1) ?? (await mainHeading(page).innerText()).trim();
      // Ancestor crumbs of the source page, by path: a link to one of them
      // (the stage page's run link) returns to it, like the crumb.
      const ancestorPaths = await breadcrumb(page)
        .getByRole("link")
        .evaluateAll((elements) =>
          elements.map(
            (element) => new URL((element as HTMLAnchorElement).href).pathname
          )
        );
      const links = await page
        .locator("main a[href], #page-drawer-content a[href]")
        .evaluateAll((elements) => [
          ...new Map(
            elements
              .filter(
                (element) =>
                  !element.closest('[aria-label="Breadcrumb"]') &&
                  element.getClientRects().length > 0
              )
              .map((element) => [
                element.getAttribute("href"),
                {
                  href: element.getAttribute("href") ?? "",
                  label: element.textContent?.trim() ?? "",
                },
              ])
          ).values(),
        ]);
      for (const { href, label } of links.filter((link) =>
        internalEntity.test(link.href)
      )) {
        await test.step(`${source} -> ${href}`, async () => {
          // Match the exact href: entity names can repeat in several tables.
          await page
            .locator(
              `main a[href=${JSON.stringify(href)}], #page-drawer-content a[href=${JSON.stringify(href)}]`
            )
            .filter({ visible: true })
            .first()
            .click();
          const destination = new URL(href, sourceURL);
          await expect(page).toHaveURL(
            (url) =>
              url.pathname === destination.pathname &&
              url.hash === destination.hash
          );
          await ready(page);
          await expect(breadcrumb(page)).toBeVisible();
          const expected = expectedName(graph, href);
          const profilesOwner = /^\/archetypes\/(\d+)\/target-profiles$/.exec(
            destination.pathname
          )?.[1];
          if (expected != null) {
            // A browser URL: destination's pathname is already a router path.
            if (isArchetypeDrawer(new URL(href, sourceURL)))
              await expect(drawerTitle(page)).toHaveText(expected);
            else if (profilesOwner != null) {
              await expect(currentCrumb(page)).toHaveText("Target profiles");
              await expect(page.locator("tr.pf-m-selected")).toContainText(
                expected
              );
            } else await expect(currentCrumb(page)).toHaveText(expected);
            // A plan run's count link ("3 applications") names the set it opens, not the run page it lands on.
            const isRunCountLink =
              /^\d+ applications$/.test(label) &&
              /^\/plan-runs\/\d+$/.test(destination.pathname);
            // So does an agent's skills summary or plan count:
            // "4 skills, 1 collection" and "5 migration plans" open the agent.
            const isAgentCountLink =
              /^\d+ (skills?|collections?|migration plans?)(, \d+ collections?)?$/.test(
                label
              ) && /^\/agents\/\d+$/.test(destination.pathname);
            // So does a plan's runs count ("2 runs"), which opens its Runs tab.
            const isPlanRunsCountLink =
              /^\d+ runs?$/.test(label) &&
              /^\/migration-plans\/\d+$/.test(destination.pathname) &&
              destination.searchParams.get("tab") === "runs";
            // So do the Skills page counts ("3 skills", "2 agents") and a
            // skill's usage summary ("2 agents, 1 collection, 1 archetype"):
            // they open the skill or collection that lists them.
            const isSkillsCountLink =
              /^\d+ (agents?|collections?|archetypes?|target profiles?|applications?|skills)(, \d+ (agents?|collections?|archetypes?|target profiles?|applications?))*$/.test(
                label
              ) && /^\/skills\//.test(destination.pathname);
            // A skill's "Attached to" facts and a plan's Target profiles
            // fact name each target profile with its archetype,
            // "{profile} ({archetype})": profile names repeat across
            // archetypes.
            const isQualifiedTargetProfile =
              /^\/(skills|migration-plans)\/\d+$/.test(
                new URL(sourceURL).pathname
              ) &&
              /#target-profile-\d+$/.test(href) &&
              label.startsWith(`${expected} (`) &&
              label.endsWith(")");
            // A skill label of an always-followed skill says so in its
            // name: "{skill} (Always followed)".
            const isAlwaysFollowedSkill =
              /^\/skills\/\d+$/.test(destination.pathname) &&
              label === `${expected} (Always followed)`;
            // The inventory Migration status links to the application's
            // Migration tab; its words are the status.
            const isMigrationStatusLink =
              /^\/applications\/\d+$/.test(destination.pathname) &&
              destination.searchParams.get("tab") === "migration";
            if (
              !/\/stages\//.test(href) &&
              !isRunCountLink &&
              !isAgentCountLink &&
              !isPlanRunsCountLink &&
              !isSkillsCountLink &&
              !isQualifiedTargetProfile &&
              !isAlwaysFollowedSkill &&
              !isMigrationStatusLink
            )
              expect(label, `mislabelled reference ${source} -> ${href}`).toBe(
                expected
              );
          }
          if (destination.pathname === new URL(sourceURL).pathname) {
            // A link to another tab of the same page (the skill's Usage fact
            // opens its Usage tab) switches tabs:
            // the trail stays the source's, and Back returns to the source.
            await expect
              .poll(() => breadcrumbTitles(page), {
                message: `${source} -> ${href}: same page trail`,
              })
              .toEqual(sourceTitles);
            await page.goBack();
            await expect(page).toHaveURL(sourceURL);
            await ready(page);
            await expect
              .poll(() => breadcrumbTitles(page))
              .toEqual(sourceTitles);
            checked++;
            return;
          }
          const ancestor = ancestorPaths.indexOf(destination.pathname);
          if (ancestor >= 0) {
            // Returning to an ancestor drops its descendants (useBreadcrumbs).
            await expect
              .poll(() => breadcrumbTitles(page), {
                message: `${source} -> ${href}: ancestor trail`,
              })
              .toEqual(sourceTitles.slice(0, ancestor + 1));
            await page.goBack();
            await expect(page).toHaveURL(sourceURL);
            await ready(page);
            await expect
              .poll(() => breadcrumbTitles(page))
              .toEqual(sourceTitles);
            checked++;
            return;
          }
          const sourceTrail = sourceTitles.length
            ? sourceTitles
            : [sourceTitle];
          const owner = graph.archetypes.find(
            (archetype) => `${archetype.id}` === profilesOwner
          )?.name;
          // The owning archetype follows the source trail; another
          // archetype's open drawer at its end is replaced, not kept.
          const replacesDrawer =
            owner != null &&
            sourceTrail.at(-1) !== owner &&
            isArchetypeDrawer(new URL(sourceURL));
          // Polled: a crumb that names a fetched entity (the owning
          // archetype) renders once that entity has loaded.
          await expect
            .poll(async () => (await trailTitles(page)).slice(0, -1), {
              message: `${source} -> ${href}: source context lost`,
            })
            .toEqual(
              owner != null && sourceTrail.at(-1) !== owner
                ? [
                    ...(replacesDrawer
                      ? sourceTrail.slice(0, -1)
                      : sourceTrail),
                    owner,
                  ]
                : sourceTrail
            );
          if (replacesDrawer) await page.goBack();
          else
            await breadcrumb(page)
              .getByRole("link", { name: sourceTitle, exact: true })
              .last()
              .click();
          await expect(page).toHaveURL(sourceURL);
          await ready(page);
          await expect.poll(() => trailTitles(page)).toEqual(sourceTitles);
          checked++;
        });
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(pageErrors).toEqual([]);
    await testInfo.attach(`${group}-coverage`, {
      body: JSON.stringify({ group, sources, checked }),
      contentType: "application/json",
    });
  });
}
