import {
  MAX_TARGET_BRANCH_BYTES,
  defaultRunBranch,
  isBranchTooLong,
  repositoryKey,
  runBranch,
} from "./run-branch";

describe("repositoryKey", () => {
  it.each([
    "https://user@GitHub.com/Konveyor/Claims.git/",
    "http://github.com:8080/konveyor/claims",
    "git@github.com:Konveyor/Claims.git",
    "ssh://git@github.com:2222/Konveyor/Claims",
  ])("knows %s as the same repository", (url) => {
    expect(repositoryKey(url)).toBe("github.com/konveyor/claims");
  });

  it("tells repositories apart, and gives no key without a URL", () => {
    expect(repositoryKey("https://github.com/konveyor/claims-intake")).toBe(
      "github.com/konveyor/claims-intake"
    );
    expect(repositoryKey("  ")).toBeUndefined();
  });
});

describe("runBranch", () => {
  it("is the typed branch for an application alone on its repository", () => {
    expect(runBranch({ id: 7, name: "Claims" }, false, "konveyor/x")).toBe(
      "konveyor/x"
    );
  });

  it("is a branch of its own for each application on a shared one", () => {
    const branchOf = (id: number, name: string) =>
      runBranch({ id, name }, true, "b");
    expect(branchOf(7, "Claims Intake (Zürich)")).toBe(
      "b-claims-intake-zurich-7"
    );
    // The same name twice, and one that gives no branch part.
    expect(branchOf(8, "Claims Intake (Zürich)")).toBe(
      "b-claims-intake-zurich-8"
    );
    expect(branchOf(9, "日本語")).toBe("b-app-9");
  });

  it("keeps the ref within 255 bytes with the longest name and id", () => {
    const branch = "é".repeat(MAX_TARGET_BRANCH_BYTES / 2);
    expect(isBranchTooLong(branch)).toBe(false);
    expect(isBranchTooLong(`${branch}a`)).toBe(true);
    const longest = runBranch(
      { id: 999_999_999_999, name: "x".repeat(60) },
      true,
      branch
    );
    expect(
      new TextEncoder().encode(`refs/heads/${longest}`).length
    ).toBeLessThanOrEqual(255);
  });
});

describe("defaultRunBranch", () => {
  it("names the plan and the UTC time, or migration without a plan", () => {
    const at = new Date("2026-12-09T07:05:03Z");
    expect(defaultRunBranch("Migración / Spring", at)).toBe(
      "konveyor/migracion-spring-20261209-070503"
    );
    expect(defaultRunBranch(undefined, at)).toBe(
      "konveyor/migration-20261209-070503"
    );
  });
});
