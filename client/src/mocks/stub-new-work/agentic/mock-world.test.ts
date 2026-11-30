import {
  MOCK_WORLD_STORAGE_KEY,
  MockWorld,
  toMockWorld,
  worldFromSearch,
} from "./mock-world";

const CONFIGURED: MockWorld = {
  scenario: "configured",
  stage: 1,
  loading: false,
  apiError: false,
};

const RUNNING_STAGE_3: MockWorld = {
  ...CONFIGURED,
  scenario: "running",
  stage: 3,
};

/** A fresh copy of the module, as on a page load at `url`. */
const loadAt = (url: string) => {
  window.history.replaceState({ key: "kept" }, "", url);
  let loaded: typeof import("./mock-world") | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<typeof import("./mock-world")>("./mock-world");
  });
  if (loaded == null) throw new Error("mock-world not loaded");
  return loaded;
};

const stored = () => {
  const value = window.sessionStorage.getItem(MOCK_WORLD_STORAGE_KEY);
  return value != null ? JSON.parse(value) : null;
};

beforeEach(() => window.sessionStorage.clear());

describe("toMockWorld", () => {
  it("defaults to the configured world", () => {
    expect(toMockWorld(undefined)).toEqual(CONFIGURED);
    expect(toMockWorld("running")).toEqual(CONFIGURED);
  });

  it("keeps valid fields and replaces invalid ones with the default", () => {
    expect(
      toMockWorld({ scenario: "running", stage: 3, loading: true })
    ).toEqual({ ...RUNNING_STAGE_3, loading: true });
    expect(
      toMockWorld({ scenario: "bogus", stage: 0, apiError: "yes" })
    ).toEqual(CONFIGURED);
    expect(toMockWorld({ stage: 1.5 }).stage).toBe(1);
  });
});

describe("worldFromSearch", () => {
  it("is undefined without mockWorld or mockStage", () => {
    expect(worldFromSearch("?tab=runs", RUNNING_STAGE_3)).toBeUndefined();
  });

  it("selects a scenario from stage 1", () => {
    expect(worldFromSearch("?mockWorld=failed", RUNNING_STAGE_3)).toEqual({
      ...CONFIGURED,
      scenario: "failed",
    });
  });

  it("selects a scenario and a stage", () => {
    expect(
      worldFromSearch("?mockWorld=running&mockStage=3", CONFIGURED)
    ).toEqual(RUNNING_STAGE_3);
  });

  it("changes only the stage of the current world", () => {
    expect(
      worldFromSearch("?mockStage=2", { ...RUNNING_STAGE_3, loading: true })
    ).toEqual({ ...RUNNING_STAGE_3, stage: 2, loading: true });
  });

  it("turns loading and apiError into flags on the configured data", () => {
    expect(worldFromSearch("?mockWorld=loading", RUNNING_STAGE_3)).toEqual({
      ...CONFIGURED,
      loading: true,
    });
    expect(worldFromSearch("?mockWorld=apiError", CONFIGURED)).toEqual({
      ...CONFIGURED,
      apiError: true,
    });
  });

  it("falls back to the default for an unknown name", () => {
    expect(worldFromSearch("?mockWorld=bogus", RUNNING_STAGE_3)).toEqual(
      CONFIGURED
    );
  });
});

describe("the world of a page load", () => {
  it("is the configured world when nothing is stored", () => {
    expect(loadAt("/applications").getMockWorld()).toEqual(CONFIGURED);
  });

  it("reads the stored world", () => {
    window.sessionStorage.setItem(
      MOCK_WORLD_STORAGE_KEY,
      JSON.stringify(RUNNING_STAGE_3)
    );
    expect(loadAt("/plan-runs").getMockWorld()).toEqual(RUNNING_STAGE_3);
  });

  it("ignores a stored value that is not JSON", () => {
    window.sessionStorage.setItem(MOCK_WORLD_STORAGE_KEY, "{");
    expect(loadAt("/plan-runs").getMockWorld()).toEqual(CONFIGURED);
  });

  it("stores the URL's world and removes the parameters from the URL", () => {
    const { getMockWorld } = loadAt(
      "/plan-runs/1?tab=runs&mockWorld=running&mockStage=3#top"
    );
    expect(getMockWorld()).toEqual(RUNNING_STAGE_3);
    expect(stored()).toEqual(RUNNING_STAGE_3);
    expect(
      `${window.location.pathname}${window.location.search}${window.location.hash}`
    ).toBe("/plan-runs/1?tab=runs#top");
    expect(window.history.state).toEqual({ key: "kept" });
  });

  it("keeps the stored world on later loads without parameters", () => {
    loadAt("/applications?mockWorld=initial");
    expect(loadAt("/applications").getMockWorld()).toEqual({
      ...CONFIGURED,
      scenario: "initial",
    });
  });

  it("keeps its scenario and stage for the page load and reads the flags live", () => {
    const { getMockWorld } = loadAt("/applications");
    expect(getMockWorld()).toEqual(CONFIGURED);
    window.sessionStorage.setItem(
      MOCK_WORLD_STORAGE_KEY,
      JSON.stringify({ ...RUNNING_STAGE_3, apiError: true })
    );
    expect(getMockWorld()).toEqual({ ...CONFIGURED, apiError: true });
  });

  it("can be replaced by setMockWorld, which stores it", () => {
    const { getMockWorld, setMockWorld } = loadAt("/applications");
    setMockWorld({ scenario: "running", stage: 3 });
    expect(getMockWorld()).toEqual(RUNNING_STAGE_3);
    expect(stored()).toEqual(RUNNING_STAGE_3);
  });
});
