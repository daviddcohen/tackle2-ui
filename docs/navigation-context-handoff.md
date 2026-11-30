# Navigation context handoff

Breadcrumbs use the existing PatternFly component and React Router 6 location state. The frontend needs no new backend endpoint or navigation service.

`useBreadcrumbs(title, fallback)` returns the displayed `breadcrumbs`, the current page's `linkCrumbs`, and a `to(path, search?)` link target for related entity links. A link target is `{ to, state }`: links spread it (`<Link {...target}>`) and imperative navigation passes both parts (`navigate(target.to, { state: target.state })`), because React Router 6 takes the state separately from the path. Child tables receive `linkCrumbs` instead of reconstructing their parent's context. `BreadCrumbPath` restores the ancestor's URL and carries only the preceding trail. Navigating to an entity already in the trail truncates descendants and restores that entity's previous view.

History state stores a flat array of `{ title, path }` entries under `breadcrumbs`. Paths retain tab, filter, sorting, pagination, drawer selection, and fragment parameters. They contain no nested history state or entity records. The current breadcrumb is plain text with `aria-current="page"`. Browser Back, Forward, and reload use their own native history entries. Sidebar navigation starts a new trail.

The shared URL persistence hook preserves unrelated location state and fragments when updating tabs or table controls. Agentic lists now use the existing URL-backed table-controls behavior. Which mock data set is served (the mock world) is chosen in the mock layer, by opening any page with `?mockWorld=` (kept for the tab, removed from the URL before the app starts); application code has no scenario or persona state, so trails and the URLs they save never carry one.

A migration that starts one run opens it with the trail of the page it started from (for example Application inventory); the toast for several runs links Plan runs with that trail. Detail error states retain the originating trail so an unavailable association still has a return path.

Sidebar = route, breadcrumb = origin. The sidebar highlights the section of the current route; the breadcrumb shows where the user came from. A plan run opened from an application keeps the Plan runs item highlighted while its trail starts at Application inventory. This is intentional, not a mismatch to fix. The sidebar perspective follows the route too: an agent opened from the Models "Used by" popover shows the Migration perspective while its trail reads Models > {agent} (the popover builds its links with `useBreadcrumbs(t("sidebar.models"), [])`). A trail's root crumb is the sidebar label of the section where the trail started, so every root title comes from a `sidebar.*` key. While an entity is loading, missing, or failed, its leaf crumb is the entity noun ("Agent", "Plan run"), never the raw ID.

The shared helper parses and formats paths with React Router's own `parsePath` and `createPath`, so there is no direct `history` dependency.

## Entity destinations

- Agents, Plans, Runs, Skills, Collections, and Applications use existing detail routes and actual resource IDs.
- Archetypes use the existing `ar:activeItem` drawer selection. The table can resolve the selected entity from its full local dataset, including entities outside the current page or filters.
- A selected Archetype's breadcrumb appears in its drawer header. The existing overlay drawer can cover the page header, so the entity trail belongs in the visible detail surface. Closing the drawer restores the list's header.
- Drawer cleanup runs before the next page is painted, preventing an outgoing drawer from retaining a second breadcrumb while navigating. Target-profile cells use PatternFly's responsive labels and header widths, with related links grouped in a single cell body.
- Target profiles use the existing owning archetype route with a `target-profile-ID` fragment. The referenced row is selected, scrolled into view, and focused. Target profile ownership comes from query data.
- Application details fetch the item by ID rather than searching the sampled inventory. Valid associated applications remain reachable even when they are absent from the inventory's current page or filters.
- Reference labels (a run's application, an Agent's Skills) are named from the lists they reference (`joinedList` in `client/src/app/api/rest/agentic/lists.ts`), so an ID never links to a differently named entity; when a list cannot be read the label shows the ID.

Breadcrumbs come only from history state set by in-app navigation; a pasted URL or a newly opened tab has no history state, so it shows the page's default (canonical) trail. One known gap: the stage run page writes `?application=` with a history replace once its agent runs load (`client/src/app/pages/agentic/plan-runs/components/use-selected-application.ts`), and in Chromium a reload that overlaps that write loses the history state, so the page shows its default trail.

Resolved Skill provenance (`SkillOrigin`) carries the IDs of its sources, so each origin links to where it is edited: the Agent and collection pages, the archetype drawer, the target profile on its archetype's target profiles page, the application's Skills tab (`client/src/app/pages/agentic/components/skill-origin.tsx`). No routing by display name is introduced.

## Verification

`e2e/navigation/navigation-context.spec.ts` discovers entity data through the running MSW transport. It visits the available list/detail/tab/drawer surfaces, clicks each unique rendered internal entity destination, checks its name and breadcrumb context, and returns through the breadcrumb to the exact source URL. Additional cases exercise long journeys, cycles, refresh, Back/Forward, list filters, tabs, a reload into another mock world, fresh tabs, loading/error/missing entities, and keyboard navigation at desktop, tablet, and mobile widths. Screenshots are attached to the responsive cases.

Responsive cases check mouse actionability for every breadcrumb link, including the Archetype drawer and selected target profile. Visibility and bounding boxes alone do not detect a drawer covering a link.

The focused Jest suite verifies ancestor truncation, drawer identity, target profile fragments, malformed history entries, flat trail storage, URL state preservation, canonical fixture labels, and existing breadcrumb rendering.

Repeatable checks:

```sh
npm run test -w client -- --runInBand
npm run build -w client
npm run test:e2e:mock -- e2e/navigation
```

The Playwright executable and module resolution follow the repository's existing local Playwright configuration. The new graph suite reads IDs and relationships from the running API instead of maintaining a separate navigation fixture.

The unavailable-Application case first loads a successful item, then forces a failed request with the item still cached. The page shows the error while preserving the existing details and breadcrumb return to the exact originating Skill Associations URL.
