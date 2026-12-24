import { targetBranchIssue } from "./target-branch";

const billing = { name: "Billing", repository: { branch: "main" } };
const ledger = { name: "Ledger", repository: { branch: "develop" } };
const orders = { name: "Orders", repository: { branch: "main" } };
const unknown = { name: "Unknown" };

describe("targetBranchIssue", () => {
  it.each([
    "feature..x",
    "feature:x",
    "feature~1",
    "a^b",
    "/feature",
    "feature/",
    "x.lock",
    "konveyor/spring boot 3",
    "konveyor//migration",
    "-feature",
  ])("refuses %s as a Git branch name", (branch) => {
    expect(targetBranchIssue(branch, [])).toEqual({ kind: "branchInvalid" });
  });

  it("names the running applications whose source branch it is", () => {
    expect(
      targetBranchIssue("main", [billing, ledger, orders, unknown])
    ).toEqual({
      kind: "branchMatchesSource",
      applications: ["Billing", "Orders"],
    });
    expect(targetBranchIssue(" develop ", [billing, ledger])).toEqual({
      kind: "branchMatchesSource",
      applications: ["Ledger"],
    });
  });
});
