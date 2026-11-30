import { TFunction } from "i18next";

import { targetBranchIssue, targetBranchMessage } from "./target-branch";

const t = ((key: string, options?: Record<string, unknown>) =>
  options != null ? `${key} ${JSON.stringify(options)}` : key) as TFunction;

const billing = { name: "Billing", repository: { branch: "main" } };
const ledger = { name: "Ledger", repository: { branch: "develop" } };
const orders = { name: "Orders", repository: { branch: "main" } };
const unknown = { name: "Unknown" };

describe("targetBranchIssue", () => {
  it("leaves an empty branch to the required rule", () => {
    expect(targetBranchIssue("", [billing])).toBeUndefined();
    expect(targetBranchIssue("  ", [billing])).toBeUndefined();
  });

  it.each([
    "feature..x",
    "feature:x",
    "feature~1",
    "a^b",
    "/feature",
    "feature/",
    "x.lock",
  ])("refuses %s as a Git branch name", (branch) => {
    expect(targetBranchIssue(branch, [])).toEqual({ kind: "branchInvalid" });
  });

  it("accepts a usable branch", () => {
    expect(
      targetBranchIssue("konveyor/migration-1764400000", [billing, ledger])
    ).toBeUndefined();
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

describe("targetBranchMessage", () => {
  it("says what makes a branch name valid", () => {
    expect(targetBranchMessage(t, { kind: "branchInvalid" })).toBe(
      "agentic.execution.targetBranchInvalid"
    );
  });

  it("names the first application and counts them", () => {
    expect(
      targetBranchMessage(t, {
        kind: "branchMatchesSource",
        applications: ["Billing", "Orders"],
      })
    ).toBe(
      'agentic.execution.targetBranchIsSource {"count":2,"application":"Billing"}'
    );
  });
});
