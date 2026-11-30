import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { RunnableApplication, targetBranchBlocker } from "@app/agentic";
import { Ref } from "@app/api/models";
import { useFetchApplications } from "@app/queries/applications";

/** Why the typed target branch cannot be used for the applications that run. */
export type TargetBranchIssue =
  | { kind: "branchInvalid" }
  | { kind: "branchMatchesSource"; applications: string[] };

/**
 * The target branch check of a run (the Run migration plan dialog, the Test
 * agent dialog): not a valid Git branch name, or the source branch of an
 * application that runs (named in the dialog's order). An empty branch is
 * the form's required rule.
 */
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

/** The field error for a target branch issue. */
export const targetBranchMessage = (
  t: TFunction,
  issue: TargetBranchIssue
): string =>
  issue.kind === "branchInvalid"
    ? t("agentic.execution.targetBranchInvalid")
    : t("agentic.execution.targetBranchIsSource", {
        count: issue.applications.length,
        application: issue.applications[0],
      });

/** The target branch check of the applications Run starts. */
export interface TargetBranchCheck {
  /** Why the branch cannot be used: the field's error. */
  error?: string;
  /** Their source branches are still being read: Run waits for them. */
  isPending: boolean;
  /**
   * Their source branches could not be read, so the branch is checked only
   * as a Git branch name. Run stays allowed: the default branch is new.
   */
  isUnchecked: boolean;
}

/**
 * Checks `branch` as the target branch of `applications` (the ones Run
 * starts), with their source branches from the Hub's application records.
 */
export const useTargetBranchCheck = (
  branch: string,
  applications: Ref[]
): TargetBranchCheck => {
  const { t } = useTranslation();
  const { data: records, isLoading, error } = useFetchApplications(false);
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
    // A failed refresh keeps the records already read; they still count.
    isUnchecked: needsRecords && error != null && records.length === 0,
  };
};
