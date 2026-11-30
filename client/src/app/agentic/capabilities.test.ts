import { withCapabilities } from "@app/test-config/capabilities";

import { type Capabilities, capabilities } from "./capabilities";

/**
 * The map as a fresh module load sees it with `MOCK` set to `mock`, in a
 * development bundle unless `nodeEnv` says otherwise.
 */
const loadWithMock = (mock: string, nodeEnv = "development"): Capabilities => {
  let loaded: Capabilities | undefined;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    jest.isolateModules(() => {
      jest.doMock("@app/env", () => ({ ENV: { MOCK: mock } }));
      loaded =
        jest.requireActual<typeof import("./capabilities")>(
          "./capabilities"
        ).capabilities;
    });
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    jest.dontMock("@app/env");
  }
  if (loaded == null) throw new Error("capabilities not loaded");
  return loaded;
};

const proposedEntries = (map: Capabilities) =>
  Object.entries(map).filter(([key]) => key !== "liveApprovals");

describe("capabilities", () => {
  it("are all off against a real Hub, so approvals use the live session", () => {
    const map = loadWithMock("off");
    expect(proposedEntries(map).length).toBeGreaterThan(0);
    expect(map.agentCapabilities).toBe(false);
    expect(proposedEntries(map).every(([, on]) => on === false)).toBe(true);
    expect(map.liveApprovals).toBe(true);
  });

  it.each([
    "stub",
    "stub=*",
    "stub=agentic-proposed",
    "stub=agentic,agentic-proposed.pass",
  ])("are all on when MOCK=%s serves the proposed agentic routes", (mock) => {
    const map = loadWithMock(mock);
    expect(proposedEntries(map).every(([, on]) => on === true)).toBe(true);
    expect(map.agentCapabilities).toBe(true);
    expect(map.liveApprovals).toBe(false);
  });

  it.each(["production", "test"])(
    "stay off with MOCK=stub in a %s bundle, where no mock runs",
    (nodeEnv) => {
      const map = loadWithMock("stub", nodeEnv);
      expect(proposedEntries(map).every(([, on]) => on === false)).toBe(true);
      expect(map.liveApprovals).toBe(true);
    }
  );

  it.each(["stub=applications", "stub=agentic"])(
    "stay off when MOCK=%s stubs no proposed route",
    (mock) => {
      const map = loadWithMock(mock);
      expect(proposedEntries(map).every(([, on]) => on === false)).toBe(true);
    }
  );
});

describe("withCapabilities", () => {
  it("starts every test with every capability on", () => {
    expect(capabilities.providers).toBe(true);
    expect(capabilities.stageApproval).toBe(true);
    expect(capabilities.liveApprovals).toBe(false);
  });

  it("switches the named capabilities off for one test", () => {
    withCapabilities({ providers: false, stageApproval: false });
    expect(capabilities.providers).toBe(false);
    expect(capabilities.defaultModel).toBe(true);
    expect(capabilities.liveApprovals).toBe(true);
  });

  it("does not leak an override into the next test", () => {
    expect(capabilities.providers).toBe(true);
    expect(capabilities.liveApprovals).toBe(false);
  });
});
