/**
 * The mock world and the signed-in role of a test.
 *
 * The world (which seeded data set the mock serves) is chosen only in the mock
 * layer: `client/src/mocks/stub-new-work/agentic/mock-world.ts` reads the
 * scenario and stage from sessionStorage once per page load, and the `loading`
 * and `apiError` flags on every request. The role is the masquerade preset the
 * app's development auth reads from localStorage. `gotoWorld` writes both
 * before any page script runs, then opens the page, so every spec states its
 * world and role and never depends on what an earlier page left behind.
 *
 * MSW keeps mock state in the page: a full `page.goto` resets it. Tests that
 * mutate data and then check another page must navigate in-app (click links,
 * or `spaNavigate`).
 */
import type { Page } from "@playwright/test";

/**
 * Whether the server under test serves the Hub's own routes and no proposed
 * one (`playwright.config.cjs`): every proposed capability is off.
 */
export const hubRoutesOnly = process.env.PLAYWRIGHT_HUB_ROUTES_ONLY === "true";

/** Masquerade presets that stand in for the Hub roles. */
export type Role = "admin" | "architect" | "migrator";

export type Scenario =
  | "initial"
  | "partialConfiguration"
  | "configured"
  | "preflightBlocked"
  | "queued"
  | "running"
  | "actionRequired"
  | "failed"
  | "completed"
  | "scale"
  | "scaleWide";

export interface World {
  /** Defaults to `architect`. */
  role?: Role;
  /** Defaults to `configured`. */
  scenario?: Scenario;
  /** 1-indexed active stage of the execution scenarios. Defaults to 1. */
  stage?: number;
  /** Every mocked read answers after a long delay. */
  loading?: boolean;
  /** Every mocked read answers 503. */
  apiError?: boolean;
}

export interface WorldOptions extends World {
  /** Query parameters added to the path (table state, `tab`, ...). */
  params?: Record<string, string>;
}

/** Keys read by the mock (sessionStorage) and the masquerade auth (localStorage). */
const MOCK_WORLD_KEY = "konveyor.mock.agentic.world";
const MASQUERADE_KEY = "tackle-masquerade-preset";

/**
 * Selects the world and role for every later page load of `page`. Init
 * scripts run in the order they were added, so the latest call wins.
 */
export const setWorld = (page: Page, world: World = {}) =>
  page.addInitScript(
    ({ worldKey, roleKey, role, stored }) => {
      window.sessionStorage.setItem(worldKey, JSON.stringify(stored));
      window.localStorage.setItem(roleKey, role);
    },
    {
      worldKey: MOCK_WORLD_KEY,
      roleKey: MASQUERADE_KEY,
      role: world.role ?? "architect",
      stored: {
        scenario: world.scenario ?? "configured",
        stage: world.stage ?? 1,
        loading: world.loading ?? false,
        apiError: world.apiError ?? false,
      },
    }
  );

/**
 * Turns the `loading` / `apiError` flags on or off in the open page, without
 * a reload: the mock reads them on every request, so the in-page mock state
 * stays.
 */
export const setMockFlags = (
  page: Page,
  flags: Pick<World, "loading" | "apiError">
) =>
  page.evaluate(
    ({ key, flags }) => {
      const stored = JSON.parse(window.sessionStorage.getItem(key) ?? "{}");
      window.sessionStorage.setItem(
        key,
        JSON.stringify({ ...stored, ...flags })
      );
    },
    { key: MOCK_WORLD_KEY, flags }
  );

/** `path` (may carry its own query and hash) with `params` added. */
export const withParams = (
  path: string,
  params: Record<string, string> = {}
) => {
  const url = new URL(path, "http://e2e.invalid");
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value);
  return `${url.pathname}${url.search}${url.hash}`;
};

/** Opens `path` in `world` (defaults: architect, `configured`). */
export const gotoWorld = async (
  page: Page,
  path: string,
  { params, ...world }: WorldOptions = {}
) => {
  await setWorld(page, world);
  return page.goto(withParams(path, params));
};

/**
 * Client-side navigation that keeps the in-page MSW state (a `page.goto`
 * would reload and reset it).
 */
export const spaNavigate = (page: Page, path: string) =>
  page.evaluate((target) => {
    window.history.pushState({}, "", target);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
