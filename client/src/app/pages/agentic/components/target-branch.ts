import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { RunnableApplication, targetBranchBlocker } from "@app/agentic";
import { Ref } from "@app/api/models";
import { useFetchApplications } from "@app/queries/applications";

export type TargetBranchIssue =
  | { kind: "branchInvalid" }
  | { kind: "branchMatchesSource"; applications: string[] };

/** An empty branch is left to the form's required rule. */
export const targetBranchIssue = (
  branch: string,
  applications: (RunnableApplication & { name: string })[]
): TargetBranchIssue | undefined => {
  if (branch.trim() === "") return undefined;
  if (targetBranchBlocker({}, branch)?.kind === "branchInvalid") {
    return { kind: "branchInvalid" };
  }
  const matching = applications.filter(
    (application) =>
      targetBranchBlocker(application, branch)?.kind === "branchMatchesSource"
  );
  return matching.length > 0
    ? {
        kind: "branchMatchesSource",
        applications: matching.map(({ name }) => name),
      }
    : undefined;
};

export const targetBranchMessage = (
  t: TFunction,
  issue: TargetBranchIssue
): string => {
  switch (issue.kind) {
    case "branchInvalid":
      return t("agentic.execution.targetBranchInvalid");
    case "branchMatchesSource":
      return t("agentic.execution.targetBranchIsSource", {
        count: issue.applications.length,
        application: issue.applications[0],
      });
  }
};

export interface TargetBranchCheck {
  error?: string;
  /** The source branches are still being read, and Run waits for them. */
  isPending: boolean;
}

export const useTargetBranchCheck = (
  branch: string,
  applications: Ref[]
): TargetBranchCheck => {
  const { t } = useTranslation();
  // When the records cannot be read, only the branch name is checked and Run
  // stays allowed.
  const { data: records, isLoading } = useFetchApplications(false);
  const issue = targetBranchIssue(
    branch,
    applications.map(({ id, name }) => ({
      name,
      repository: records.find((record) => record.id === id)?.repository,
    }))
  );
  const needsRecords = applications.length > 0;
  return {
    error: issue != null ? targetBranchMessage(t, issue) : undefined,
    isPending: needsRecords && isLoading,
  };
};
