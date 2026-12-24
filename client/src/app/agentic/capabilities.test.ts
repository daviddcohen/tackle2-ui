import type { Capabilities } from "./capabilities";

/** The map as the app loads it with `MOCK` set to `mock`. */
const loadWithMock = (mock: string, nodeEnv: string): Capabilities => {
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

describe("capabilities", () => {
  it.each([
    ["against a real Hub", "off", "development"],
    ["in a production bundle, where no mock runs", "stub", "production"],
  ])("are all off %s", (_where, mock, nodeEnv) => {
    // Without the proposed approval route, approvals use the live session.
    const { liveApprovals, ...proposed } = loadWithMock(mock, nodeEnv);
    expect(liveApprovals).toBe(true);
    expect(proposed).toHaveProperty("providers");
    expect(new Set(Object.values(proposed))).toEqual(new Set([false]));
  });

  it("are all on where the mock serves the proposed routes", () => {
    const { liveApprovals, ...proposed } = loadWithMock("stub", "development");
    expect(liveApprovals).toBe(false);
    expect(new Set(Object.values(proposed))).toEqual(new Set([true]));
  });
});
