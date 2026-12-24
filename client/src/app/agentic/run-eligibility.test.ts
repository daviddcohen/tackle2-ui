import {
  applicationRunBlocker,
  defaultTargetBranch,
  runStartCheck,
  targetBranchBlocker,
} from "./run-eligibility";
import { ApplicationMigrationView } from "./types";

const repository = {
  url: "https://github.com/konveyor/example",
  branch: "main",
};
const linked = { repository, identities: [{ role: "source" }] };

describe("applicationRunBlocker", () => {
  it("blocks an application without a Git repository", () => {
    expect(applicationRunBlocker({})).toEqual({ kind: "noRepository" });
    expect(
      applicationRunBlocker({
        repository: { kind: "subversion", url: "https://svn.example/repo" },
      })
    ).toEqual({ kind: "unsupportedRepository" });
    expect(
      applicationRunBlocker({
        ...linked,
        repository: { ...repository, kind: "" },
      })
    ).toBeUndefined();
  });

  it("blocks an application with no credential to push with", () => {
    const blocker = { kind: "noCredential" };
    const unlinked = { repository, identities: [{ role: "maven" }] };
    expect(applicationRunBlocker(linked, [])).toBeUndefined();
    expect(applicationRunBlocker(unlinked, [])).toEqual(blocker);
    // Only the default source credential stands in for a linked one.
    expect(
      applicationRunBlocker(unlinked, [{ kind: "source", default: true }])
    ).toBeUndefined();
    expect(
      applicationRunBlocker(unlinked, [
        { kind: "source", default: false },
        { kind: "maven", default: true },
      ])
    ).toEqual(blocker);
    // The credentials could not be read: nothing is said.
    expect(applicationRunBlocker(unlinked)).toBeUndefined();
  });
});

describe("targetBranchBlocker", () => {
  // What go-git refuses when the harness checks the branch out.
  it.each([
    "",
    "feature..x",
    "release.lock",
    "konveyor/spring boot 3",
    "bell\u0007",
    "glob*",
    "at@{1}",
    "konveyor//migration",
    "-leading-dash",
    "konveyor/.hidden",
  ])("refuses %j, which Git does not take", (branch) => {
    expect(targetBranchBlocker(linked, branch)?.kind).toBe("branchInvalid");
  });

  it.each(["feature/a-b_c.d", "ünïcode"])("takes %j", (branch) => {
    expect(targetBranchBlocker(linked, branch)).toBeUndefined();
  });

  it("takes the default target branch", () => {
    expect(targetBranchBlocker(linked, defaultTargetBranch())).toBeUndefined();
  });
});

describe("runStartCheck", () => {
  const blockedView = (
    fields: Partial<ApplicationMigrationView> = {}
  ): ApplicationMigrationView => ({
    configured: true,
    intervention: "none",
    stages: [],
    preflight: "blocked",
    preflightReason: "Plan not Ready.",
    ...fields,
  });
  const check = (fields?: Partial<ApplicationMigrationView>, isServed = true) =>
    runStartCheck(linked, undefined, blockedView(fields), isServed);

  it("takes the server's block and review only where it reports them", () => {
    expect(check()).toEqual({ kind: "blocked", reason: "Plan not Ready." });
    expect(check({ preflight: "reviewRequired" })).toEqual({
      kind: "reviewRequired",
      reason: "Plan not Ready.",
    });
    expect(check({}, false)).toBeUndefined();
  });

  it("leaves a run in progress and a Not configured application to the user", () => {
    expect(check({ runPhase: "Running" })).toBeUndefined();
    expect(check({ configured: false })).toBeUndefined();
  });

  it("reports the application's own blocker before the server's", () => {
    expect(runStartCheck({}, undefined, blockedView(), true)).toEqual({
      kind: "blocked",
      blocker: { kind: "noRepository" },
    });
  });
});
