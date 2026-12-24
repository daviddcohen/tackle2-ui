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
already listening there. `PLAYWRIGHT_PORT=<port>` picks another port. To test a
server you started yourself, point the suite at it:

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
inventory without `applicationMigrations` (the views are composed on the
client), `config-plane/skill-usage-hub-routes.spec.ts` the
skill page's Usage tab and form, and `execution-plane/stage-questions.spec.ts`
the agent's questions and requests in the live session of a running stage. They
run only against a mock that serves the Hub's own routes, which
`PLAYWRIGHT_HUB_ROUTES_ONLY=true` starts on port 9021; the whole suite skips
them otherwise. The smoke, page health and visual consistency specs run both
ways; many others test proposed features and fail there. To use a server of
your own, start it with the `MOCK` value in `playwright.config.cjs` and set
`PLAYWRIGHT_BASE_URL` too.

```bash
PLAYWRIGHT_HUB_ROUTES_ONLY=true npm run test:e2e:mock -- \
  e2e/navigation/smoke.spec.ts e2e/config-plane/page-health.spec.ts \
  e2e/execution-plane/inventory-composed-migrations.spec.ts \
  e2e/config-plane/skill-usage-hub-routes.spec.ts \
  e2e/execution-plane/stage-questions.spec.ts \
  e2e/navigation/visual-consistency.spec.ts
```

Failures keep a screenshot, a trace and the error context under
`test-results/playwright/`; open a trace with
`npx playwright show-trace <path>/trace.zip`.

## What each folder covers

| Folder             | Covers                                                                                                                                                                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config-plane/`    | Configuration plane: Models, Providers, Agents, Skills, Skill collections and target profiles. Create, edit, rename and delete with their effect on other pages, Manage skills, a skill's usage, and page health per role (no console errors, raw i18n keys, `undefined`/`NaN`). |
| `execution-plane/` | Execution plane: the inventory Migration column and next actions, the plan wizard, starting migrations (one application and many), approving, canceling and deleting plan runs, the skills a run gets, and a stage's logs, transcript and questions.                             |
| `navigation/`      | Routes, sidebar and perspectives, hierarchy breadcrumbs (one trail per page; Back returns to the source), not-found states, URL-backed tabs, and regression checks for the pages outside the agentic UI.                                                                         |
| `data-layer/`      | What the plan runs list and the inventory show while the Hub does not answer, and that they catch up by themselves (Playwright's fake clock).                                                                                                                                    |
| `support/`         | Shared helpers, imported as `../support`: `test`/`expect` with fixtures, the mock world and role, the fake clock, locators and interactions, and mock API calls.                                                                                                                 |

## Conventions

- **Import from `../support`**, not `@playwright/test`, so every spec shares the
  same `test` fixtures (`pageErrors`, `diagnostics` + `expectHealthy`).
- **The world and role are explicit.** Open pages with
  `gotoWorld(page, path, { role, scenario, stage, loading, apiError, params })`
  (defaults: `architect`, `configured`, stage 1). It writes the mock world
  (sessionStorage, read by `client/src/mocks/stub-new-work/agentic/mock-world.ts`
  once per page load) and the masquerade preset (localStorage) before any page
  script runs. `setWorld` does the same for the next load (`page.reload()`),
  and `setMockFlags` turns `loading` / `apiError` on in the open page. Roles
  are the masquerade presets, which follow the Hub role seed. Never use a
  hard-coded host: the base URL comes from `playwright.config.cjs`.
- **Mock state lives in the page.** MSW resets on every `page.goto`, so each
  test starts from the fixtures and tests are independent and parallel-safe. To
  check the effect of a write on another page, navigate in-app (click a link or
  `spaNavigate`), never `page.goto`.
- **Selectors:** roles and accessible names first (`getByRole`, `field(dialog,
"Name")` for labelled inputs). Ids only for typeahead inputs (`pickTypeahead`,
  `pickMulti`).
- **No sleeps.** Use web-first assertions (`await expect(locator)...`) and
  `expect.poll`. `nextFrames(page)` waits two animation frames for UI that
  settles "a frame later"; polling tests advance a fake clock. Do not add
  `waitForTimeout`. `waitForLoadState("networkidle")` is used only where a test
  asserts that something does _not_ happen after all data has loaded.
- **Mock time is the fake clock.** The mock reads the page's clock, so run
  progress, transcript and log growth, polling and React Query retries move
  with Playwright's clock: `page.clock.install()` before the page opens, then
  `expectVisibleWithinClock(page, locator)`, or
  `expectWithinClock(page, async () => expect(await read()).toBe(...))` for
  anything but visibility, instead of long timeouts. Both step the clock one
  second at a time and give up only after 60 s of it (and 8 s of real time),
  within the test's own timeout. Do not step the clock inside `expect.poll`:
  its limit is real time, and a slow machine fits fewer fake seconds in it.
  `advanceClock(page, seconds)` moves the clock by a fixed time.
- **Known defects:** a test that asserts correct behavior for a known open bug is
  marked `test.fail(true, "<short reason>")` with a comment naming the issue.
  When the bug is fixed Playwright reports "expected to fail but passed": remove
  the marker.
- No screenshots or files written by tests (Playwright captures them on failure),
  no `console.log`.
