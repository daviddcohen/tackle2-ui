import { TFunction } from "i18next";

import {
  ApplicationMigrationView,
  EntityId,
  EntityRef,
  MigrationPlan,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { preflightReasons } from "@app/api/rest/agentic";

import { RunRow, isMigratedBy } from "./run-rows";
import {
  plansOf,
  targetProfileCandidates,
  toRunTargetProfile,
} from "./run-target-profile";

/** Run again: what an application's earlier run ran. */
export interface RunAgainRun {
  plan: EntityRef;
  /**
   * null: it used none. Absent: plans do not use target profiles, or it was
   * not recorded.
   */
  targetProfile?: { id: number; name: string } | null;
  /** The model it named, if it named one. */
  modelId?: EntityId;
  excludedSkills: readonly EntityId[];
}

/** What a row's plan and target profile are worked out from. */
export interface RowPlanContext {
  plans: readonly MigrationPlan[];
  migrationOf: (applicationId: number) => ApplicationMigrationView | undefined;
  /** Where several target profiles lead to the plan (`toRunTargetProfile`). */
  preferredTargetProfiles: (
    applicationId: number,
    planId: EntityId
  ) => readonly (number | null | undefined)[];
  t: TFunction;
}

const pathsOf = (row: RunRow, { migrationOf }: RowPlanContext) =>
  migrationOf(row.id)?.migrationPaths ?? [];

/** Whether the target profiles are missing from a view that is configured. */
export const areTargetProfilesUnread = (
  view: ApplicationMigrationView | undefined
) =>
  capabilities.targetProfilePlans &&
  view?.configured === true &&
  view.migrationPaths == null;

/** Why `plan` cannot run, when it cannot. */
export const planBlockerText = ({ runBlocker }: MigrationPlan, t: TFunction) =>
  runBlocker != null ? preflightReasons(t)(runBlocker) : undefined;

/** The row blocked for `reason`; one blocked already keeps its own. */
const blockedFor = (row: RunRow, reason: string): RunRow =>
  row.status === "blocked" ? row : { ...row, status: "blocked", reason };

/** The row blocked by `plan`, when that cannot run. */
const blockedByPlan = (row: RunRow, plan: MigrationPlan, t: TFunction) => {
  const reason = planBlockerText(plan, t);
  return reason != null
    ? blockedFor(
        row,
        t("agentic.runWizard.planBlocked", { plan: plan.name, reason })
      )
    : row;
};

/** The row running `plan`. */
export const withPlan = (
  row: RunRow,
  { id, name }: MigrationPlan,
  context: RowPlanContext
): RunRow => ({
  ...row,
  plan: { id, name },
  ...(capabilities.targetProfilePlans
    ? {
        targetProfile: toRunTargetProfile(
          targetProfileCandidates(pathsOf(row, context), id),
          context.preferredTargetProfiles(row.id, id)
        ),
      }
    : {}),
  ...(row.status !== "blocked" && isMigratedBy(context.migrationOf(row.id), id)
    ? { isMigrated: true }
    : {}),
});

/** The row whose given plan is not in the list any more. */
export const withoutItsPlan = (
  row: RunRow,
  plan: EntityRef | undefined,
  { t }: RowPlanContext
): RunRow =>
  plan == null
    ? row
    : blockedFor(
        { ...row, plan },
        t("agentic.runWizard.planUnavailable", { plan: plan.name })
      );

/**
 * The row where each application has its own plan: `own`, or none yet. A plan
 * that cannot run, or no longer exists, blocks the row until it gets another.
 */
export const withOwnPlan = (
  row: RunRow,
  own: EntityRef | undefined,
  context: RowPlanContext
): RunRow => {
  const { plans, migrationOf, t } = context;
  const ownPlans = plansOf(pathsOf(row, context));
  const possiblePlans = ownPlans.filter((possible) =>
    plans.some(({ id }) => id === possible.id)
  );
  if (own != null) {
    const plan = plans.find(({ id }) => id === own.id);
    const planned =
      plan != null
        ? blockedByPlan(withPlan(row, plan, context), plan, t)
        : withoutItsPlan(row, own, context);
    return {
      ...planned,
      possiblePlans,
      ...(planned.status !== row.status ? { isPlanBlocked: true } : {}),
    };
  }
  return capabilities.targetProfilePlans &&
    row.status !== "blocked" &&
    ownPlans.length === 0 &&
    !areTargetProfilesUnread(migrationOf(row.id))
    ? {
        ...row,
        possiblePlans,
        isNotConfigured: true,
        reason: t("agentic.runWizard.notConfiguredReason"),
      }
    : { ...row, possiblePlans };
};

/**
 * The plan a row opens with: the only one its target profiles lead to or, of
 * several, the one its latest run ran. Never one that cannot run.
 */
export const defaultPlan = (
  { id: applicationId, possiblePlans = [] }: RunRow,
  { plans, migrationOf }: RowPlanContext
): MigrationPlan | undefined => {
  const latest = migrationOf(applicationId)?.planRunPlan;
  const candidate =
    possiblePlans.length === 1
      ? possiblePlans[0]
      : possiblePlans.find(({ id }) => id === latest?.id);
  return plans.find(
    ({ id, runBlocker }) => id === candidate?.id && runBlocker == null
  );
};

/**
 * The row running its earlier run's plan and target profile. When it can no
 * longer run that way it is blocked, never given another plan or profile.
 */
export const withEarlierRun = (
  row: RunRow,
  earlier: RunAgainRun,
  context: RowPlanContext
): RunRow => {
  const { plans, migrationOf, t } = context;
  const plan = plans.find(({ id }) => id === earlier.plan.id);
  if (plan == null) return withoutItsPlan(row, earlier.plan, context);
  const { targetProfile: _chosen, ...rerun } = withPlan(row, plan, context);
  const planned = blockedByPlan(rerun, plan, t);
  // Not recorded: nothing said of it, nothing sent.
  if (!capabilities.targetProfilePlans || earlier.targetProfile === undefined) {
    return planned;
  }
  const candidates = targetProfileCandidates(pathsOf(row, context), plan.id);
  if (earlier.targetProfile === null) {
    return { ...planned, targetProfile: { candidates } };
  }
  const { id: profileId, name: profile } = earlier.targetProfile;
  const path = candidates.find(
    ({ targetProfile }) => targetProfile.id === profileId
  );
  return path != null
    ? { ...planned, targetProfile: { candidates, path } }
    : blockedFor(
        planned,
        areTargetProfilesUnread(migrationOf(row.id))
          ? t("agentic.plan.targetProfilesField.loadFailed")
          : t("agentic.runWizard.profileNoLongerUses", {
              profile,
              plan: plan.name,
            })
      );
};
