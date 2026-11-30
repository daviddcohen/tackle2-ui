import {
  ApplicationMigrationView,
  ResolvePlanSkillsRequest,
  SkillsByStage,
  planStagesInOrder,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import {
  isResolveEndpointMissing,
  useResolvePlanSkillsList,
} from "@app/queries/agentic";

import { StartGroup } from "./start-groups";

/** One plan run's skills, as the dialog previews them. */
export interface RunGroupSkills {
  /**
   * What each stage gets, marked excluded by the plan only. Undefined while
   * loading, on an error, or when the server does not report it.
   */
  skills?: SkillsByStage;
  isLoading: boolean;
  isError: boolean;
  /** Absent when retrying cannot help (the plan is gone). */
  onRetry?: () => void;
}

/** The plans list the dialog's groups take their stages from. */
export interface RunPlansStatus {
  isLoading: boolean;
  /** The list failed to load: no group can say its plan is gone. */
  isError: boolean;
  refetch: () => void;
}

/**
 * The skills of each plan run Run starts, in group order. One application
 * on its own plan and its default target profile reads the skills its
 * migration view already has; any other group asks the resolver for the
 * plan's stages (with the plan's exclusions) and these applications, each
 * with its target profile pick. A group still waiting for a target profile
 * asks nothing. Nothing is fetched unless `enabled`, nor without
 * `planSkillResolve` (those groups read as not reported).
 */
export const useRunGroupSkills = (
  groups: StartGroup[],
  migrations: Record<number, ApplicationMigrationView | undefined>,
  plansStatus: RunPlansStatus,
  enabled: boolean
): RunGroupSkills[] => {
  const inputs = groups.map((group) => {
    const [first] = group.applications;
    const own =
      group.applications.length === 1 ? migrations[first.id] : undefined;
    const pick = group.targetProfiles.get(first?.id);
    const ownSkills =
      own?.plan?.id === group.plan.id &&
      (pick === undefined || pick === (own.targetProfile?.id ?? null))
        ? own.skills
        : undefined;
    const { migrationPlan } = group;
    const request: ResolvePlanSkillsRequest | undefined =
      ownSkills != null || migrationPlan == null || group.isTargetProfileMissing
        ? undefined
        : {
            stages: planStagesInOrder(migrationPlan).map((stage) => ({
              agent: { id: stage.agent.id },
              name: stage.name,
            })),
            excludedSkills: (migrationPlan.excludedSkills ?? []).map(
              (skill) => ({ id: skill.id })
            ),
            applications: group.applications.map(({ id }) => {
              const targetProfile = group.targetProfiles.get(id);
              return {
                id,
                ...(targetProfile !== undefined
                  ? {
                      targetProfile:
                        targetProfile === null ? null : { id: targetProfile },
                    }
                  : {}),
              };
            }),
          };
    return { group, ownSkills, request };
  });
  const queries = useResolvePlanSkillsList(
    inputs.map(({ request }) => request),
    { enabled: enabled && capabilities.planSkillResolve }
  );
  return inputs.map(({ group, ownSkills, request }, index) => {
    const { skillsByStage, isFetching, fetchError, refetch } = queries[index];
    const isMissing =
      fetchError != null && isResolveEndpointMissing(fetchError);
    const isLoading =
      ownSkills == null &&
      ((request == null && plansStatus.isLoading) ||
        (request != null &&
          isFetching &&
          (skillsByStage == null || fetchError != null)));
    // Without its plan nothing can be resolved for the group, which is an
    // error, not a server that does not report skills. When the plans list
    // failed, retrying it can help; when it loaded without this plan
    // (deleted meanwhile), nothing can.
    const isPlanMissing =
      ownSkills == null &&
      group.migrationPlan == null &&
      !plansStatus.isLoading;
    const isPlanGone = isPlanMissing && !plansStatus.isError;
    return {
      skills: ownSkills ?? (isMissing ? undefined : skillsByStage),
      isLoading,
      isError:
        isPlanMissing ||
        (ownSkills == null && fetchError != null && !isMissing && !isLoading),
      onRetry: isPlanGone
        ? undefined
        : isPlanMissing
          ? plansStatus.refetch
          : () => void refetch(),
    };
  });
};
