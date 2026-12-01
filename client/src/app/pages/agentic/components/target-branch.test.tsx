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
    "konveyor/spring boot 3",
    "konveyor//migration",
    "-feature",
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

describe("targetBranchIssue: applications on one repository", () => {
  const app = (name: string, url: string) => ({
    name,
    repository: { url, branch: "main" },
  });

  it("refuses one branch for two applications on the same repository", () => {
    expect(
      targetBranchIssue("konveyor/migration-1", [
        app("Customers", "https://github.com/konveyor/example-applications"),
        app("Inventory", "https://github.com/konveyor/inventory"),
        app("Orders", "https://GitHub.com/konveyor/example-applications.git/"),
      ])
    ).toEqual({
      kind: "sharedRepository",
      applications: ["Customers", "Orders"],
    });
  });

  it("lets applications on different repositories share the branch", () => {
    expect(
      targetBranchIssue("konveyor/migration-1", [
        app("Customers", "https://github.com/konveyor/example-applications"),
        app("Inventory", "https://github.com/konveyor/inventory"),
        { name: "No repository" },
        { name: "Empty URL", repository: { url: " " } },
        { name: "Empty URL too", repository: { url: "" } },
      ])
    ).toBeUndefined();
  });

  it("names both applications", () => {
    expect(
      targetBranchMessage(t, {
        kind: "sharedRepository",
        applications: ["Customers", "Orders"],
      })
    ).toBe(
      'agentic.execution.targetBranchSharedRepository {"first":"Customers","second":"Orders"}'
    );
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
