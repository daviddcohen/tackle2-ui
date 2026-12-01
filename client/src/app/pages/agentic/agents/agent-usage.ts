import { useTranslation } from "react-i18next";

import { EntityId, MigrationPlan, PlanAgentUse } from "@app/agentic";

/**
 * Listed plans with at least one Stage assigned to the Agent: its usage on
 * the Agents list and its page. Delete counts every plan on the Hub
 * (`useAgentDeleteBlockedReason`).
 */
export const getPlansUsingAgent = (
  agentId: EntityId,
  plans: MigrationPlan[]
): MigrationPlan[] =>
  plans.filter((plan) =>
    plan.stages.some((stage) => stage.agent?.id === agentId)
  );

/**
 * Why Delete is disabled, from every plan on the Hub that names the Agent in
 * a stage, the ones the plans list leaves out (applied with kubectl or
 * GitOps) included, since the Hub deletes an Agent a plan still names. Those
 * are named, as the Agent's usage does not show them. Undefined `uses` (the
 * read is loading or failed) is unknown usage, so Delete is never enabled on
 * a guess. No reason when it is unused.
 */
export const useAgentDeleteBlockedReason = () => {
  const { t } = useTranslation();
  return (
    agentId: EntityId,
    uses: PlanAgentUse[] | undefined
  ): string | undefined => {
    if (uses == null) return t("agentic.common.usageUnchecked");
    const using = uses.filter(({ agentIds }) => agentIds.includes(agentId));
    const listedCount = using.filter(({ isListed }) => isListed).length;
    const unlisted = using
      .filter(({ isListed }) => !isListed)
      .map(({ name }) => name)
      .sort((a, b) => a.localeCompare(b));
    if (unlisted.length === 0) {
      return listedCount > 0
        ? t("agentic.agent.deleteInUse", { count: listedCount })
        : undefined;
    }
    return listedCount > 0
      ? t("agentic.agent.deleteInUseAlsoUnlisted", {
          count: listedCount,
          names: unlisted,
        })
      : t("agentic.agent.deleteInUseUnlisted", {
          count: unlisted.length,
          names: unlisted,
        });
  };
};
