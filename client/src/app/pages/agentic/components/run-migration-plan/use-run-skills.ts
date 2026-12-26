import * as React from "react";

import {
  EntityId,
  EntityRef,
  MigrationPlan,
  ResolvePlanSkillsRequest,
  planStagesInOrder,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import {
  planSkillsState,
  useResolvePlanSkillsList,
} from "@app/queries/agentic";
import { universalComparator } from "@app/utils/utils";

import {
  isPlanExcludedRow,
  planExcludedSkillIds,
  runExclusionsToSend,
  withRunExclusions,
} from "./run-exclusions";
import { RunAgainRun } from "./run-row-plans";
import { RunRow } from "./run-rows";
import { runTargetProfileFields } from "./run-target-profile";

const toSkillsRequest = (
  plan: MigrationPlan,
  rows: readonly RunRow[]
): ResolvePlanSkillsRequest => ({
  stages: planStagesInOrder(plan).map(({ agent, name }) => ({
    agent: { id: agent.id },
    name,
  })),
  excludedSkills: (plan.excludedSkills ?? []).map(({ id }) => ({ id })),
  applications: rows.map(({ id, targetProfile }) => ({
    id,
    ...(targetProfile != null
      ? { targetProfile: runTargetProfileFields(targetProfile).targetProfile }
      : {}),
  })),
});

/**
 * The skills of the Run migration plan wizard, plan by plan: what each stage
 * gets for the plan's applications, and what the runs leave out. They are read
 * while a step shows them, but not during a start, which would wait for them.
 */
export const useRunSkills = ({
  runningRows,
  plans,
  rerun,
  isLocked,
  isStarting,
}: {
  runningRows: RunRow[];
  plans: MigrationPlan[];
  rerun?: ReadonlyMap<number, RunAgainRun>;
  /** Runs of this wizard started: the exclusions stay for a retry. */
  isLocked: boolean;
  isStarting: boolean;
}) => {
  const [isSkillsShown, setSkillsShown] = React.useState(false);
  const onSkillsShown = React.useCallback(() => {
    setSkillsShown(true);
    return () => setSkillsShown(false);
  }, []);
  // The skills each plan's runs leave out. Run again starts from every skill
  // that any earlier run of the plan left out, for all of its runs.
  const [exclusionsByPlan, setExclusionsByPlan] = React.useState<
    ReadonlyMap<EntityId, readonly EntityId[]>
  >(() => {
    const byPlan = new Map<EntityId, EntityId[]>();
    rerun?.forEach(({ plan, excludedSkills }) =>
      byPlan.set(plan.id, [
        ...new Set([...(byPlan.get(plan.id) ?? []), ...excludedSkills]),
      ])
    );
    return byPlan;
  });
  // The last skill cleared or included again, for screen readers.
  const [lastChange, setLastChange] = React.useState<{
    skill: EntityRef;
    included: boolean;
  }>();
  // The plan most applications run first, then by name.
  const groups = plans
    .map((plan) => ({
      plan,
      rows: runningRows.filter((row) => row.plan?.id === plan.id),
    }))
    .filter(({ rows }) => rows.length > 0)
    .sort(
      (a, b) =>
        b.rows.length - a.rows.length ||
        universalComparator(a.plan.name, b.plan.name)
    );
  const skillsQueries = useResolvePlanSkillsList(
    groups.map(({ plan, rows }) => toSkillsRequest(plan, rows)),
    { enabled: isSkillsShown && !isStarting }
  );
  const sections = groups.map(({ plan, rows }, index) => {
    const query = skillsQueries[index];
    const skillsState = planSkillsState(query);
    const resolved = query?.skillsByStage;
    const exclusions = exclusionsByPlan.get(plan.id) ?? [];
    return {
      plan,
      rows,
      isEmpty:
        resolved != null &&
        [...resolved.stages, ...resolved.everyStage].every(
          ({ skills }) => skills.length === 0
        ),
      /** The skills before the exclusions of these runs. */
      resolved,
      shown:
        resolved != null ? withRunExclusions(resolved, exclusions) : undefined,
      isPlanExcluded: isPlanExcludedRow(
        resolved != null ? planExcludedSkillIds(resolved) : new Set()
      ),
      /** The skills the plan's runs leave out, as sent. */
      exclusionsToSend: capabilities.skillExclusions
        ? runExclusionsToSend(resolved, exclusions)
        : [],
      isLoading: skillsState === "loading",
      isError: skillsState === "error",
      onRetry: () => void query?.refetch(),
      canInclude: capabilities.skillExclusions && skillsState === "ready",
    };
  });

  return {
    /** A step shows the skills: read them; returns the cleanup. */
    onShown: onSkillsShown,
    /** Whether a run can leave a skill out. */
    canExclude: capabilities.skillExclusions,
    /** One section per plan the start covers. */
    sections,
    lastChange,
    /** The exclusions stay: run again, or runs of this wizard started. */
    isLocked: isLocked || rerun != null,
    setIncluded: (planId: EntityId, skill: EntityRef, included: boolean) => {
      setExclusionsByPlan((current) => {
        const others = (current.get(planId) ?? []).filter(
          (id) => id !== skill.id
        );
        return new Map(current).set(
          planId,
          included ? others : [...others, skill.id]
        );
      });
      setLastChange({ skill, included });
    },
  };
};
