import {
  applicationRunBlocker,
  defaultTargetBranch,
  runBlocker,
  targetBranchBlocker,
} from "./run-eligibility";

describe("applicationRunBlocker", () => {
  it("blocks an application without a repository URL", () => {
    expect(applicationRunBlocker({})).toEqual({ kind: "noRepository" });
    expect(applicationRunBlocker({ repository: { url: "" } })).toEqual({
      kind: "noRepository",
    });
  });

  it("lets an application with a repository through", () => {
    expect(
      applicationRunBlocker({
        repository: { url: "https://github.com/konveyor/example" },
      })
    ).toBeUndefined();
  });
});

describe("targetBranchBlocker", () => {
  const app = {
    repository: { url: "https://github.com/konveyor/example", branch: "main" },
  };

  it("blocks a branch that is not a valid git refname", () => {
    expect(targetBranchBlocker(app, "")).toMatchObject({
      kind: "branchInvalid",
    });
    expect(targetBranchBlocker(app, "feature..x")).toMatchObject({
      kind: "branchInvalid",
    });
    expect(targetBranchBlocker(app, "release.lock")).toMatchObject({
      kind: "branchInvalid",
    });
  });

  it("blocks the source branch, the harness never pushes onto it", () => {
    expect(targetBranchBlocker(app, "main")).toEqual({
      kind: "branchMatchesSource",
      branch: "main",
    });
    expect(targetBranchBlocker(app, " main ")).toEqual({
      kind: "branchMatchesSource",
      branch: "main",
    });
  });

  it("lets another valid branch through", () => {
    expect(targetBranchBlocker(app, "konveyor/migration-1")).toBeUndefined();
    expect(
      targetBranchBlocker({ repository: { url: "u" } }, "main")
    ).toBeUndefined();
    expect(defaultTargetBranch()).toMatch(/^konveyor\/migration-\d+$/);
    expect(targetBranchBlocker(app, defaultTargetBranch())).toBeUndefined();
  });
});

describe("runBlocker", () => {
  it("checks the repository first, then the branch once one is chosen", () => {
    expect(runBlocker({}, "main")).toEqual({ kind: "noRepository" });
    const app = { repository: { url: "u", branch: "main" } };
    expect(runBlocker(app)).toBeUndefined();
    expect(runBlocker(app, "main")).toEqual({
      kind: "branchMatchesSource",
      branch: "main",
    });
    expect(runBlocker(app, "konveyor/migration-1")).toBeUndefined();
  });
});
