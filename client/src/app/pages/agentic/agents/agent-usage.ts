import { useTranslation } from "react-i18next";

import { EntityId, MigrationPlan, PlanAgentUse } from "@app/agentic";

/**
 * Plans with at least one Stage assigned to the Agent. The Hub does not
 * check references and would delete an Agent a plan still uses, so the list
 * and the detail page disable Delete while this is non-empty.
 */
export const getPlansUsingAgent = (
  agentId: EntityId,
  plans: MigrationPlan[]
): MigrationPlan[] =>
  plans.filter((plan) =>
    plan.stages.some((stage) => stage.agent?.id === agentId)
  );

/**
 * How many plans on the Hub name the Agent in a stage, the ones the plans
 * list leaves out (applied with kubectl or GitOps) included: the Delete
 * check, since the Hub deletes an Agent a plan still names.
 */
export const countPlansUsingAgent = (
  agentId: EntityId,
  uses: PlanAgentUse[]
): number => uses.filter(({ agentIds }) => agentIds.includes(agentId)).length;

/**
 * Why Delete is disabled, from the number of plans using the agent:
 * undefined while that is unknown (the plans query is loading or failed),
 * so Delete is never enabled on a guess. No reason when it is unused.
 */
export const useAgentDeleteBlockedReason = () => {
  const { t } = useTranslation();
  return (planCount: number | undefined): string | undefined =>
    planCount == null
      ? t("agentic.common.usageUnchecked")
      : planCount > 0
        ? t("agentic.agent.deleteInUse", { count: planCount })
        : undefined;
};
