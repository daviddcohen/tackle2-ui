import {
  applicationRunBlocker,
  defaultTargetBranch,
  hasSourceCredential,
  targetBranchBlocker,
} from "./run-eligibility";

const repository = { url: "https://github.com/konveyor/example" };
const source = (isDefault = false) => ({ kind: "source", default: isDefault });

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

  it("blocks an application with no credential to push with", () => {
    expect(applicationRunBlocker({ repository, identities: [] }, [])).toEqual({
      kind: "noCredential",
    });
    expect(
      applicationRunBlocker({ repository, identities: [] }, [source(true)])
    ).toBeUndefined();
    expect(
      applicationRunBlocker(
        { repository, identities: [{ role: "source" }] },
        []
      )
    ).toBeUndefined();
    // The identities could not be read: a missing credential is not known.
    expect(
      applicationRunBlocker({ repository, identities: [] })
    ).toBeUndefined();
  });

  it("blocks a repository the harness cannot clone: only Git is", () => {
    expect(
      applicationRunBlocker({
        repository: { kind: "subversion", url: "https://svn.example/repo" },
      })
    ).toEqual({ kind: "unsupportedRepository" });
    for (const kind of ["", "git", " Git "]) {
      expect(
        applicationRunBlocker({
          repository: { kind, url: "https://github.com/konveyor/example" },
        })
      ).toBeUndefined();
    }
  });
});

describe("hasSourceCredential", () => {
  it("finds the credential linked to the application with the role source", () => {
    expect(
      hasSourceCredential({ identities: [{ role: "source" }] }, undefined)
    ).toBe(true);
    expect(hasSourceCredential({ identities: [{ role: "source" }] }, [])).toBe(
      true
    );
  });

  it("falls back to the default credential of kind source", () => {
    expect(hasSourceCredential({ identities: [] }, [source(true)])).toBe(true);
  });

  it("does not count a linked credential of another role", () => {
    expect(
      hasSourceCredential({ identities: [{ role: "maven" }] }, [source()])
    ).toBe(false);
  });

  it("does not count a source credential that is neither linked nor default", () => {
    expect(hasSourceCredential({}, [source()])).toBe(false);
  });

  it("does not count a default credential of another kind", () => {
    expect(
      hasSourceCredential({ identities: [] }, [
        { kind: "maven", default: true },
      ])
    ).toBe(false);
  });

  it("cannot tell without the identities when none is linked", () => {
    expect(hasSourceCredential({ identities: [] }, undefined)).toBeUndefined();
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

  // What go-git refuses for refs/heads/<branch> when the harness checks
  // the target branch out.
  it.each([
    "konveyor/spring boot 3",
    "tab\tname",
    "bell\u0007",
    "del\u007f",
    "what?",
    "glob*",
    "bracket[1]",
    "back\\slash",
    "at@{1}",
    "@",
    "konveyor/@",
    "konveyor//migration",
    "-leading-dash",
    "trailing-dot.",
    ".hidden",
    "konveyor/.hidden",
    "konveyor/part.lock/x",
  ])("blocks %j as go-git does", (branch) => {
    expect(targetBranchBlocker(app, branch)).toMatchObject({
      kind: "branchInvalid",
    });
  });

  it.each([
    "konveyor/migration-1764400000",
    "feature/a-b_c.d",
    "konveyor/-dash-inside",
    "user@example",
    "release/1.x",
    "ünïcode",
  ])("lets %j through", (branch) => {
    expect(targetBranchBlocker(app, branch)).toBeUndefined();
  });

  it("checks the branch as the dialog sends it, without surrounding spaces", () => {
    expect(targetBranchBlocker(app, "  konveyor/migration-1 ")).toBeUndefined();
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
