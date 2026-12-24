/**
 * The mock world: which seeded data set the agentic mock serves. Only the
 * mock layer reads it; application code never knows about it.
 *
 * A world is a scenario, the active stage of the execution scenarios, and two
 * flags that apply to every mocked read: `loading` (reads answer after 10 s)
 * and `apiError` (reads answer 503).
 *
 * The world lives in sessionStorage under `MOCK_WORLD_STORAGE_KEY` (JSON), so
 * it survives in-app navigation and reloads in the same tab. The scenario and
 * stage seed the mock data, so the mock reads them once per page load:
 * changing them means reloading the page. The two flags change no data and
 * are read on every request, so a test can make a loaded page's next request
 * fail. Two ways to set the world:
 * - in the browser, open any page with `?mockWorld=<name>` and optionally
 *   `&mockStage=<n>`. `<name>` is a scenario, `loading` or `apiError` (both on
 *   the `configured` data). `scale` is the configured world with many more
 *   applications and runs (`scale-world.ts`); `scaleWide` is `scale` with
 *   skills that reach many archetypes, applications and migration plans
 *   (`scale-wide-world.ts`). The parameters are stored and removed from the
 *   URL before the app starts.
 * - in Playwright, write the storage key before any page script runs
 *   (`page.addInitScript`, see `e2e/support/mock-world.ts`).
 */

export const MOCK_SCENARIOS = [
  "initial",
  "partialConfiguration",
  "configured",
  "preflightBlocked",
  "queued",
  "running",
  "actionRequired",
  "failed",
  "completed",
  "scale",
  "scaleWide",
] as const;

export type MockScenario = (typeof MOCK_SCENARIOS)[number];

export interface MockWorld {
  scenario: MockScenario;
  /**
   * 1-indexed stage shown as active in the execution scenarios; in `scale`
   * and `scaleWide`, at 2 every run that had not ended is canceled, and
   * from 3 on there is no run at all.
   */
  stage: number;
  /** Every mocked read answers after a long delay. */
  loading: boolean;
  /** Every mocked read answers 503. */
  apiError: boolean;
}

export const MOCK_WORLD_STORAGE_KEY = "konveyor.mock.agentic.world";

const DEFAULT_WORLD: MockWorld = {
  scenario: "configured",
  stage: 1,
  loading: false,
  apiError: false,
};

const isScenario = (value: unknown): value is MockScenario =>
  typeof value === "string" &&
  (MOCK_SCENARIOS as readonly string[]).includes(value);

const isStage = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1;

/** A world from untrusted input: each invalid or missing field is the default. */
export const toMockWorld = (value: unknown): MockWorld => {
  const raw: Record<string, unknown> =
    value != null && typeof value === "object" ? { ...value } : {};
  return {
    scenario: isScenario(raw.scenario) ? raw.scenario : DEFAULT_WORLD.scenario,
    stage: isStage(raw.stage) ? raw.stage : DEFAULT_WORLD.stage,
    loading: raw.loading === true,
    apiError: raw.apiError === true,
  };
};

/**
 * The world `?mockWorld=` and `?mockStage=` select, on top of `current`;
 * `undefined` when the query has neither. A new `mockWorld` starts at stage 1
 * unless `mockStage` says otherwise.
 */
export const worldFromSearch = (
  search: string,
  current: MockWorld
): MockWorld | undefined => {
  const params = new URLSearchParams(search);
  const name = params.get("mockWorld");
  const stage = params.get("mockStage");
  if (name == null && stage == null) return undefined;
  const flag = name === "loading" || name === "apiError";
  return toMockWorld({
    ...(name == null
      ? current
      : {
          scenario: flag ? "configured" : name,
          loading: name === "loading",
          apiError: name === "apiError",
        }),
    stage: stage != null ? Number(stage) : name == null ? current.stage : 1,
  });
};

/** The stored world; `undefined` when nothing (readable) is stored. */
const readStoredWorld = (): MockWorld | undefined => {
  try {
    const stored = window.sessionStorage.getItem(MOCK_WORLD_STORAGE_KEY);
    return stored != null ? toMockWorld(JSON.parse(stored)) : undefined;
  } catch {
    return undefined;
  }
};

const storeWorld = (world: MockWorld) => {
  try {
    window.sessionStorage.setItem(
      MOCK_WORLD_STORAGE_KEY,
      JSON.stringify(world)
    );
  } catch {
    // Storage unavailable: the world lasts for this page load only.
  }
};

let current: MockWorld | undefined;

/** The world of this page load, with the flags as stored now. */
export const getMockWorld = (): MockWorld => {
  current ??= readStoredWorld() ?? DEFAULT_WORLD;
  const stored = readStoredWorld();
  return stored != null
    ? { ...current, loading: stored.loading, apiError: stored.apiError }
    : current;
};

/**
 * Selects a world for the rest of this page load and stores it. Mock unit
 * tests use it; in the browser the world comes from storage or the URL.
 */
export const setMockWorld = (world: Partial<MockWorld> = {}) => {
  current = toMockWorld(world);
  storeWorld(current);
};

/** Copies `?mockWorld=` / `?mockStage=` into storage and drops them from the URL. */
const seedFromUrl = () => {
  const url = new URL(window.location.href);
  const world = worldFromSearch(url.search, readStoredWorld() ?? DEFAULT_WORLD);
  if (world == null) return;
  storeWorld(world);
  current = world;
  url.searchParams.delete("mockWorld");
  url.searchParams.delete("mockStage");
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`
  );
};

if (typeof window !== "undefined") {
  seedFromUrl();
}
