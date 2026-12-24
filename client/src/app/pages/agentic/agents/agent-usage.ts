import { useTranslation } from "react-i18next";

import { EntityId, MigrationPlan, PlanAgentUse } from "@app/agentic";
import { universalComparator } from "@app/utils/utils";

export const sortedNames = (users: readonly { name: string }[]): string[] =>
  users.map(({ name }) => name).sort(universalComparator);

export const getPlansUsingAgent = (
  agentId: EntityId,
  plans: MigrationPlan[]
): MigrationPlan[] =>
  plans.filter((plan) =>
    plan.stages.some((stage) => stage.agent?.id === agentId)
  );

/**
 * Why Delete is disabled. The Hub would delete an agent that a plan still
 * uses. `uses` has every plan and is undefined until the plans are read. When
 * the plans list leaves out one that uses the agent (made with kubectl), the
 * reason names every plan that does.
 */
export const useAgentDeleteBlockedReason = () => {
  const { t } = useTranslation();
  return (
    agentId: EntityId,
    uses: PlanAgentUse[] | undefined
  ): string | undefined => {
    if (uses == null) return t("agentic.common.usageUnchecked");
    const using = uses.filter(({ agentIds }) => agentIds.includes(agentId));
    if (using.length === 0) return undefined;
    return using.some(({ isListed }) => !isListed)
      ? t("agentic.common.usedByNames", { names: sortedNames(using) })
      : t("agentic.agent.deleteInUse");
  };
};
