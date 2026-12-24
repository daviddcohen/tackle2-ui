import { TFunction } from "i18next";

import {
  ApplicationMigrationView,
  CredentialIdentity,
  EntityId,
  EntityRef,
  RunStatus,
  runStartCheck,
  targetBranchBlocker,
} from "@app/agentic";
import { Application, Ref } from "@app/api/models";
import i18n from "@app/i18n";

import { repositoryKey, runBranch } from "./run-branch";
import { RunTargetProfile } from "./run-target-profile";

/** One candidate application, as the applications table lists it. */
export interface RunRow {
  id: number;
  name: string;
  archetypes: Ref[];
  /** Whether it can start. */
  status: "ready" | "blocked";
  /** Why it is blocked or not configured. */
  reason?: string;
  /** Other applications of the inventory hold its repository. */
  sharesRepository: boolean;
  /** The branch its run pushes to (`runBranch`). */
  branch: string;
  /** A run of this application, of any plan, that is active or of this start. */
  inProgressRun?: string;
  inProgressStatus?: RunStatus;
  /** Why the server asks for a review before a run starts. */
  reviewReason?: string;
  /** Its latest run is of `plan` and succeeded. */
  isMigrated?: boolean;
  /** Why the dialog did not start it on this plan. */
  notStartedReason?: string;
  /** The migration plan its run uses. */
  plan?: EntityRef;
  /**
   * The target profile its run uses with that plan. Undefined while plans do
   * not use target profiles, or where run again has none recorded.
   */
  targetProfile?: RunTargetProfile;
  /** Where each has its own plan: the plans its target profiles lead to. */
  possiblePlans?: EntityRef[];
  /** No target profile of it leads to a plan, and none is chosen for it. */
  isNotConfigured?: boolean;
  /** Only its own plan blocks it: another can be chosen. */
  isPlanBlocked?: boolean;
}

/** Whether a row can be ticked and, where each has its own plan, given one. */
export const takesPlan = ({ status, isPlanBlocked }: RunRow) =>
  status !== "blocked" || isPlanBlocked === true;

/**
 * What a row's Status column says and the Status filter matches, in the
 * table's order: the rows the user can act on come first.
 */
export const RUN_ROW_STATUSES = [
  "notStarted",
  "ready",
  "reviewRequired",
  "migrated",
  "inProgress",
  "notConfigured",
  "blocked",
] as const;

export type RunRowDisplay = (typeof RUN_ROW_STATUSES)[number];

/** Every status that holds for a row, the one its Status column says first. */
export const runRowStatuses = (row: RunRow): RunRowDisplay[] => {
  if (row.status === "blocked") {
    return row.notStartedReason != null
      ? ["notStarted", "blocked"]
      : ["blocked"];
  }
  const holds: [RunRowDisplay, boolean][] = [
    ["notStarted", row.notStartedReason != null],
    ["inProgress", row.inProgressRun != null],
    ["reviewRequired", row.reviewReason != null],
    ["migrated", row.isMigrated === true],
    ["notConfigured", row.isNotConfigured === true],
  ];
  const statuses = holds.flatMap(([status, isHeld]) =>
    isHeld ? [status] : []
  );
  return statuses.length > 0 ? statuses : ["ready"];
};

/** What a row's Status column says. */
export const runRowDisplay = (row: RunRow): RunRowDisplay =>
  runRowStatuses(row)[0];

/**
 * A row's place in the table, by its status. Of the rows that can start, one
 * that needs a choice between several plans comes first.
 */
export const runRowSortRank = (row: RunRow): number => {
  const status = runRowDisplay(row);
  const rank = RUN_ROW_STATUSES.indexOf(status);
  return status === "ready" &&
    row.plan == null &&
    (row.possiblePlans ?? []).length > 0
    ? rank - 0.5
    : rank;
};

/** A row that can start, but only by the user's own decision. */
export const isHeldBack = ({ inProgressRun, reviewReason }: RunRow) =>
  inProgressRun != null || reviewReason != null;

/**
 * Which rows start chosen to run. "ready": the user brought the applications,
 * so all that can start. "linked": the dialog proposes them, so those whose
 * target profiles lead to the plan and that it did not migrate yet. Neither
 * takes a row that `isHeldBack`.
 */
export type RunPreselect = "ready" | "linked" | "none";

/** Whether a row starts chosen to run: ticked, or with its plan filled in. */
export const isPreselected = (row: RunRow, preselect: RunPreselect) => {
  if (preselect === "none" || row.status === "blocked" || isHeldBack(row)) {
    return false;
  }
  return (
    preselect === "ready" ||
    (row.isMigrated !== true && (row.targetProfile?.candidates.length ?? 0) > 0)
  );
};

/** A plan run and the branch it pushes to, on its application's repository. */
export interface BranchRun {
  name: string;
  application: Ref;
  /** The repository key of its application, when it has one. */
  repository?: string;
  branch: string;
  /** The start that created it (`PlanRun.startLabel`), when the UI did. */
  startLabel?: string;
  status?: RunStatus;
}

/** The candidates as rows, in name order, each with what blocks it. */
export const toRunRows = ({
  applications,
  identities,
  branch,
  repositoryApplications,
  activeRuns,
  migrationOf,
  t,
}: {
  applications: Application[];
  /** The Hub identities; undefined when they cannot be read. */
  identities: readonly CredentialIdentity[] | undefined;
  /** The target branch, "" while it is not a valid one. */
  branch: string;
  repositoryApplications: ReadonlyMap<string, readonly Ref[]>;
  /** The runs that take their branch: not ended, or of this start. */
  activeRuns: readonly BranchRun[];
  migrationOf: (applicationId: number) => ApplicationMigrationView | undefined;
  t: TFunction;
}): RunRow[] => {
  const reason = (key: string, options?: { run: string }) =>
    t(`agentic.execution.startDialog.reason.${key}`, options);
  const rows = applications.flatMap((application): RunRow[] => {
    if (application.id == null) return [];
    const { id, name } = application;
    const repository = repositoryKey(application.repository?.url);
    const sharesRepository =
      repository != null &&
      (repositoryApplications.get(repository) ?? []).some(
        (other) => other.id !== id
      );
    const row: RunRow = {
      id,
      name,
      archetypes: application.archetypes ?? [],
      status: "ready",
      sharesRepository,
      branch:
        branch === "" ? "" : runBranch({ id, name }, sharesRepository, branch),
    };
    const blocked = (text: string | undefined): RunRow[] => [
      { ...row, status: "blocked", reason: text },
    ];
    const check = runStartCheck(application, identities, migrationOf(id));
    if (check?.kind === "blocked") {
      return blocked(
        "blocker" in check ? reason(check.blocker.kind) : check.reason
      );
    }
    if (
      targetBranchBlocker(application, row.branch)?.kind ===
      "branchMatchesSource"
    ) {
      return blocked(reason("branchIsSource"));
    }
    const active = activeRuns.find(
      (run) =>
        repository != null &&
        run.repository === repository &&
        row.branch !== "" &&
        run.branch === row.branch
    );
    if (active != null) {
      return blocked(reason("activeRun", { run: active.name }));
    }
    const inProgress = activeRuns.find((run) => run.application.id === id);
    return [
      {
        ...row,
        inProgressRun: inProgress?.name,
        inProgressStatus: inProgress?.status,
        reviewReason:
          check?.kind === "reviewRequired" ? check.reason : undefined,
      },
    ];
  });
  // One collator for the sort: `localeCompare` sets one up for each pair,
  // which held up typing in the branch field on a large inventory.
  const { compare } = new Intl.Collator(i18n.language ?? "en", {
    numeric: true,
  });
  return rows.sort((a, b) => compare(a.name, b.name));
};

/** Whether the application's latest run is of `planId` and succeeded. */
export const isMigratedBy = (
  view: ApplicationMigrationView | undefined,
  planId: EntityId
) => view?.planRunPlan?.id === planId && view.runPhase === "Succeeded";
