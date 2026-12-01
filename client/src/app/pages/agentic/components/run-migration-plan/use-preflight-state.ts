import * as React from "react";

import {
  ApplicationMigrationMap,
  EntityId,
  EntityRef,
  MigrationPlan,
  PlanRunBlocker,
  PreflightFixedPlan,
  StartApplicationMigrationsRequest,
  UNCONFIGURED_MIGRATION,
  isPreflightReady,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Ref } from "@app/api/models";
import { universalComparator } from "@app/utils/utils";

import { runExclusionsToSend } from "./run-exclusions";
import {
  ArchetypeTargetProfiles,
  PlanChoice,
  PreflightRow,
  TargetProfileChoice,
  TargetProfilePicks,
  archetypeTargetProfiles,
  groupReadyApplicationsByPlan,
  pickForArchetype,
  startApplicationIds,
  startTargetProfiles,
  targetProfileChoice,
} from "./start-groups";
import { RunPlansStatus, useRunGroupSkills } from "./use-run-group-skills";

/** The form of the Run migration plan dialog. */
export interface MigrationPreflightValues extends PlanChoice {
  targetBranch: string;
}

/** Skill ids each plan run excludes on its own, by plan id. */
export type RunExclusions = Readonly<Record<EntityId, readonly EntityId[]>>;

export interface PreflightStateOptions {
  applications: Ref[];
  migrations: ApplicationMigrationMap;
  plans: MigrationPlan[];
  plansStatus: RunPlansStatus;
  /** The plan choice as the form holds it now. */
  choice: PlanChoice;
  /** Opened from a migration plan: every application runs it. */
  fixedPlan?: PreflightFixedPlan;
  /** The failed run's plan, when the dialog runs it again. */
  rerunPlan?: EntityRef;
  /** The skills each plan run excludes when the dialog opens. */
  initialExcludedSkills?: RunExclusions;
}

/** Several candidates: the user picks one. */
export const hasTargetProfileChoice = (
  choice: TargetProfileChoice | undefined
) =>
  (choice?.kind === "picked" || choice?.kind === "required") &&
  choice.candidates.length > 1;

/**
 * What the Run migration plan dialog shows and starts, from the selected
 * applications, their views, the plans and the plan choice: the rows by
 * name, which ready rows run (all of them, or those picked from a fixed
 * plan), the target profile each runs on, the plan runs Run starts
 * (`startGroups`, which the skills preview and the request both read), the
 * skills each run excludes on its own, and what blocks Run. Kept while the
 * dialog is open, so switching the plan choice back restores the picks.
 */
export const usePreflightState = ({
  applications,
  migrations,
  plans,
  plansStatus,
  choice,
  fixedPlan,
  rerunPlan,
  initialExcludedSkills,
}: PreflightStateOptions) => {
  const [targetProfilePicks, setTargetProfilePicks] =
    React.useState<TargetProfilePicks>({});
  const [runExclusions, setRunExclusions] = React.useState<RunExclusions>(
    initialExcludedSkills ?? {}
  );
  // Fixed plan only: the ready applications the user picked, all of them
  // until the first change (readiness can arrive after the dialog opens).
  const [pickedIds, setPickedIds] = React.useState<ReadonlySet<number>>();
  // Here, not in the preview, so it survives the preview hiding and showing.
  const [isSkillsExpanded, setSkillsExpanded] = React.useState(false);

  // By name, like the inventory. A backend may omit an application no plan
  // resolves for.
  const rows: PreflightRow[] = [...applications]
    .sort((a, b) => universalComparator(a.name, b.name))
    .map((application) => ({
      application,
      migration: migrations[application.id] ?? UNCONFIGURED_MIGRATION,
    }));
  const readyApplications = rows
    .filter(({ migration }) => isPreflightReady(migration))
    .map(({ application }) => application);
  const isFixedPlan = fixedPlan != null;
  // Nothing to pick when no row is ready: the alert and the reasons say why.
  const isSelectable = isFixedPlan && readyApplications.length > 0;
  const runApplications =
    isFixedPlan && pickedIds != null
      ? readyApplications.filter((application) => pickedIds.has(application.id))
      : readyApplications;
  const runIds = new Set(runApplications.map((application) => application.id));
  const pickRow = (id: number, isSelecting: boolean) => {
    const next = new Set(runIds);
    if (isSelecting) next.add(id);
    else next.delete(id);
    setPickedIds(next);
  };
  // From the partial state a click selects every ready row, like the
  // inventory's bulk selector.
  const pickAllRows = (isSelecting: boolean) =>
    setPickedIds(
      new Set(
        isSelecting || runApplications.length < readyApplications.length
          ? readyApplications.map((application) => application.id)
          : []
      )
    );

  const isPlanMissing =
    choice.planSelection === "single" && choice.planId === "";
  // The rows Run starts: from a fixed plan only the selected ready rows.
  const startRows = rows.filter(({ application }) =>
    runIds.has(application.id)
  );
  // The target profile a ready row runs on, for the plan choice; none
  // before a plan is picked for all.
  const choiceOf = ({
    application,
    migration,
  }: PreflightRow): TargetProfileChoice | undefined =>
    isPreflightReady(migration) && !isPlanMissing
      ? targetProfileChoice(
          migration,
          choice,
          targetProfilePicks[application.id]
        )
      : undefined;
  // Only a row that starts offers a choice: from a plan, an unselected row
  // shows its default, like a row that is not ready.
  const rowChoice = (row: PreflightRow) =>
    runIds.has(row.application.id) ? choiceOf(row) : undefined;
  const pickTargetProfile = (applicationId: number, targetProfileId: number) =>
    setTargetProfilePicks((current) => ({
      ...current,
      [applicationId]: targetProfileId,
    }));
  // One select per archetype that sets every row of it at once, when two or
  // more rows that start choose among its target profiles.
  const archetypePicks = archetypeTargetProfiles(
    startRows.flatMap((row) => {
      const rowPick = rowChoice(row);
      return rowPick != null &&
        rowPick.kind !== "server" &&
        hasTargetProfileChoice(rowPick)
        ? [
            {
              applicationId: row.application.id,
              candidates: rowPick.candidates,
            },
          ]
        : [];
    })
  );
  const pickArchetypeTargetProfile = (
    group: ArchetypeTargetProfiles,
    targetProfileId: number
  ) =>
    setTargetProfilePicks((current) =>
      pickForArchetype(group, targetProfileId, current)
    );
  // Rows that start but still need a target profile pick: Run waits for
  // them. With each application's plan they are in no plan run yet.
  const awaitingProfileCount = startRows.filter(
    (row) => rowChoice(row)?.kind === "required"
  ).length;

  const knownPlans = [fixedPlan, rerunPlan].filter(
    (plan): plan is EntityRef => plan != null
  );
  const groupStarts = (planChoice: PlanChoice) =>
    groupReadyApplicationsByPlan(
      startRows,
      planChoice,
      plans,
      targetProfilePicks,
      knownPlans
    );
  const startGroups = groupStarts(choice);

  // Resolved while the preview is open, and whenever a plan run excludes
  // skills (a rerun's), so Run sends only exclusions that still resolve.
  const excludedOf = (id: EntityId) => runExclusions[id] ?? [];
  const groupSkills = useRunGroupSkills(
    startGroups,
    migrations,
    plansStatus,
    isSkillsExpanded ||
      startGroups.some((group) => excludedOf(group.plan.id).length > 0)
  );
  const exclusionsToSend = (id: EntityId) => {
    if (!capabilities.skillExclusions) return [];
    const index = startGroups.findIndex((group) => group.plan.id === id);
    return runExclusionsToSend(groupSkills[index]?.skills, excludedOf(id));
  };
  const setIncluded = (planId: EntityId, skill: EntityRef, included: boolean) =>
    setRunExclusions((current) => {
      const others = (current[planId] ?? []).filter((id) => id !== skill.id);
      return {
        ...current,
        [planId]: included ? others : [...others, skill.id],
      };
    });

  // A plan whose stage Agent has no Model or several, or a required
  // parameter without a default, cannot run (the run sets none), nor one the
  // Hub reports not Ready (its run would wait, never start).
  const planBlockers = startGroups.flatMap((group) => {
    const blocker = group.migrationPlan?.runBlocker;
    return blocker != null ? [{ plan: group.plan, blocker }] : [];
  }) satisfies { plan: EntityRef; blocker: PlanRunBlocker }[];
  // The same, by row: a ready row whose plan cannot run does not start, so
  // it does not read Ready. From a plan, every ready row runs that plan.
  const fixedPlanBlocker = isFixedPlan
    ? plans.find((plan) => plan.id === fixedPlan.id)?.runBlocker
    : undefined;
  const rowBlocker = ({
    application,
    migration,
  }: PreflightRow): PlanRunBlocker | undefined => {
    if (!isPreflightReady(migration)) return undefined;
    if (isFixedPlan) return fixedPlanBlocker;
    return startGroups.find((group) =>
      group.applications.some(({ id }) => id === application.id)
    )?.migrationPlan?.runBlocker;
  };

  // What Run sends. Before a plan is picked for all, nothing can be sent
  // (Run is disabled): the label still names the applications that run.
  const startCount = isPlanMissing
    ? runApplications.length
    : startApplicationIds(startGroups).length +
      (choice.planSelection === "recommended" ? awaitingProfileCount : 0);

  const toRequest = (
    values: MigrationPreflightValues
  ): StartApplicationMigrationsRequest => {
    const groups = groupStarts(values);
    const excludedSkills = groups
      .map((group) => ({
        plan: { id: group.plan.id },
        skills: exclusionsToSend(group.plan.id).map((id) => ({ id })),
      }))
      .filter((entry) => entry.skills.length > 0);
    const targetProfiles = startTargetProfiles(groups);
    return {
      applicationIds: startApplicationIds(groups),
      planSelection: values.planSelection,
      planId: values.planSelection === "single" ? values.planId : undefined,
      targetBranch: values.targetBranch.trim(),
      ...(targetProfiles != null ? { targetProfiles } : {}),
      ...(excludedSkills.length > 0 ? { excludedSkills } : {}),
    };
  };

  return {
    rows,
    readyCount: readyApplications.length,
    isFixedPlan,
    isSelectable,
    runIds,
    runApplications,
    pickRow,
    pickAllRows,
    isPlanMissing,
    rowChoice,
    // Whether any ready row, selected or not, chooses among target profiles.
    hasTargetProfileChoices: rows.some((row) =>
      hasTargetProfileChoice(choiceOf(row))
    ),
    pickTargetProfile,
    targetProfilePicks,
    archetypePicks,
    pickArchetypeTargetProfile,
    awaitingProfileCount,
    startGroups,
    skills: {
      groups: groupSkills,
      isExpanded: isSkillsExpanded,
      setExpanded: setSkillsExpanded,
      runExclusions,
      setIncluded,
      excludedCount: startGroups.reduce(
        (count, group) => count + exclusionsToSend(group.plan.id).length,
        0
      ),
      // The failed run's own exclusions that Run still sends (they still
      // resolve, the plan does not exclude them already, the user kept them).
      hasRerunExclusions: startGroups.some((group) =>
        exclusionsToSend(group.plan.id).some((id) =>
          initialExcludedSkills?.[group.plan.id]?.includes(id)
        )
      ),
    },
    planBlockers,
    rowBlocker,
    // The ready rows whose plan can run.
    startableCount: rows.filter(
      (row) => isPreflightReady(row.migration) && rowBlocker(row) == null
    ).length,
    startCount,
    // Whether the choices let Run start (the form's own rules aside).
    isRunnable:
      startCount > 0 && awaitingProfileCount === 0 && planBlockers.length === 0,
    toRequest,
  };
};

export type PreflightState = ReturnType<typeof usePreflightState>;
