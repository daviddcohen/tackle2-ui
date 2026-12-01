# Agentic end-to-end suite (Playwright)

Regression suite for the agentic migration UI running against the MSW-mocked
backend (`MOCK=stub`). The repository's main end-to-end suite is Cypress
(`cypress/`); this suite covers the agentic pages and flows.

## Running

```bash
npm run test:e2e:mock                 # whole suite, starts its own dev server
npm run test:e2e:mock -- e2e/config-plane               # one folder
npm run test:e2e:mock -- -g "plan wizard"               # by title
npm run test:e2e:mock -- --ui                           # Playwright UI mode
npm run test:e2e:mock:typecheck                         # tsc for e2e/
```

The command starts `MOCK=stub AUTH_REQUIRED=false npm run start:dev -w client`
on port 9020 (so it never takes over a dev server on 9000), or reuses a server
already listening there. To test a server you started yourself, point the
suite at it:

```bash
MOCK=stub AUTH_REQUIRED=false npm run start:dev -w client -- --port 7016
PLAYWRIGHT_BASE_URL=http://127.0.0.1:7016 npm run test:e2e:mock
```

First time only: `npx playwright install chromium`.

### Live smoke in Chromium, Firefox and WebKit

Tests tagged `@smoke` (`navigation/smoke.spec.ts`: the shell, a `?mockWorld=`
link, a list, a plan, a run and the template files) form a short smoke run.
`PLAYWRIGHT_ALL_BROWSERS=true` adds Firefox and WebKit projects that run only
`@smoke` tests:

```bash
npx playwright install firefox webkit   # first time only
PLAYWRIGHT_ALL_BROWSERS=true npm run test:e2e:mock -- --grep @smoke
```

### Hub routes only

`MOCK=stub` serves the proposed routes too, so every proposed capability is
on. `execution-plane/inventory-composed-migrations.spec.ts` covers the
inventory as today's Hub serves it (`applicationMigrations` off, the views
composed on the client) and runs only against a mock that serves the Hub's
own routes; the whole suite skips it otherwise:

```bash
MOCK=stub=agentic,applications,archetypes,assessments,questionnaires,stakeholders,platforms,dev-support \
  AUTH_REQUIRED=false npm run start:dev -w client -- --port 7016
PLAYWRIGHT_HUB_ROUTES_ONLY=true PLAYWRIGHT_BASE_URL=http://127.0.0.1:7016 \
  npm run test:e2e:mock -- e2e/execution-plane/inventory-composed-migrations.spec.ts
```

Failures keep a screenshot, a trace and the error context under
`test-results/playwright/`; open a trace with
`npx playwright show-trace <path>/trace.zip`.

The full run (about 670 tests) takes about 5 minutes with Playwright's default
workers (half the CPU cores, 9 when measured); the navigation link sweep
(`navigation/entity-links.spec.ts`, about 13 minutes of test time spread over
the workers) is the longest part.

## What each folder covers

| Folder             | Covers                                                                                                                                                                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config-plane/`    | Configuration plane: Models, Providers, Agents, Skills and Skill collections. Lists, row actions and in-use guards, create/edit forms and validation, RBAC per role, cross-entity effects of renames and deletes, and a per-role/scenario page-health matrix (no console errors, raw i18n keys, `undefined`/`NaN`). |
| `execution-plane/` | Execution plane: the inventory Migration column and next actions, preflight and starting migrations, plan runs (list and its filters, detail, approval, stage progression, stage runs), the plan wizard, plan impact, and execution RBAC per role.                                                                  |
| `navigation/`      | Routes, sidebar and perspectives, breadcrumbs and navigation context (history-state trails, an exhaustive link sweep), not-found states, URL-backed tabs, and regression checks for the existing (non-agentic) pages the agentic UI touched.                                                                        |
| `data-layer/`      | The mock API contract (the Hub's status codes and semantics on the agentic routes, the proposed routes' bodies), query behavior seen on the network (no retries on 404, no `/NaN` requests), cache invalidation after writes, and polling policy (driven by Playwright's fake clock).                               |
| `support/`         | Shared helpers, imported as `../support`: `test`/`expect` with fixtures, the mock world and role, the fake clock, locators and interactions, mock API calls, the fixture graph.                                                                                                                                     |

## Conventions

- **Import from `../support`**, not `@playwright/test`, so every spec shares the
  same `test` fixtures (`pageErrors`, `diagnostics` + `expectHealthy`).
- **The world and role are explicit.** Open pages with
  `gotoWorld(page, path, { role, scenario, stage, loading, apiError, params })`
  (defaults: `architect`, `configured`, stage 1). It writes the mock world
  (sessionStorage, read by `client/src/mocks/stub-new-work/agentic/mock-world.ts`
  once per page load) and the masquerade preset (localStorage) before any page
  script runs. `setWorld` does the same for the next load (`page.reload()`),
  `setMockFlags` turns `loading` / `apiError` on in the open page, and
  `switchRole` changes the role from the masthead without a reload. Roles are
  the masquerade presets, which follow the Hub role seed. Never use a
  hard-coded host: the base URL comes from `playwright.config.cjs`.
- **Mock state lives in the page.** MSW resets on every `page.goto`, so each
  test starts from the fixtures and tests are independent and parallel-safe. To
  check the effect of a write on another page, navigate in-app (click a link or
  `spaNavigate`), never `page.goto`.
- **Selectors:** roles and accessible names first (`getByRole`, `field(dialog,
"Name")` for labelled inputs). Ids only where PatternFly gives no unique
  accessible name (typeahead inputs such as `#model-provider-select-input`).
  Copy may move to i18n keys, but English text stays the same.
- **No sleeps.** Use web-first assertions (`await expect(locator)...`) and
  `expect.poll`. `nextFrames(page)` waits two animation frames for UI that
  settles "a frame later"; polling tests advance a fake clock. Do not add
  `waitForTimeout`. `waitForLoadState("networkidle")` is used only where a test
  asserts that something does _not_ happen after all data has loaded.
- **Mock time is the fake clock.** The mock reads the page's clock, so run
  progress, transcript and log growth, polling and React Query retries move
  with Playwright's clock: `page.clock.install()` before the page opens, then
  `advanceClock(page, seconds)`, `expect.poll(afterClock(page, seconds, read))`
  or `expectVisibleAfterClock(page, locator)`, instead of long timeouts. For a
  wait of many fake seconds (a poll and its retries), use
  `expectVisibleWithinClock(page, locator, seconds)`: it steps the clock one
  second at a time up to a fake-time limit, so a slow machine gets the same
  fake time instead of running out of real time.
  Two kinds of wait stay real: the `loading` delay, which the mock service
  worker waits out outside the page's clock (those assertions pass a
  `{ timeout: 20_000 }` with a comment), and three first-render checks (two
  routes and the application form) that allow 15 s on a busy dev server and
  wait on no mock time.
- **Known defects:** a test that asserts correct behavior for a known open bug is
  marked `test.fail(true, "<short reason>")` with a comment naming the issue and
  listed below. When the bug is fixed Playwright reports "expected to fail but
  passed": remove the marker and the entry here.
- No screenshots or files written by tests (Playwright captures them on failure),
  no `console.log`.

## Known open issues (`test.fail`)

| Test                                                                             | Issue                                                                                                                                                                                              |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `execution-plane/stage-observability.spec.ts` "arrow keys move between the tabs" | PatternFly 6.7 `Tabs` render `role="tablist"` and `role="tab"` but handle no arrow keys, so Left/Right (WAI-ARIA tabs pattern) do nothing; Tab and Enter/Space work. Affects every PF tabbed page. |
