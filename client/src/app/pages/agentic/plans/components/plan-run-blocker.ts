import { TFunction } from "i18next";

import { HubRef, MigrationPlan, PreflightFixedPlan } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";

/**
 * Why "Run migration plan" is off for a plan, or undefined when the plan can
 * run. The list row menu, the plan page Actions menu and the Runs tab empty
 * state show the same text. The first that applies wins: no target profile
 * uses it (it has no applications of its own), no stages, no applications, and
 * applications not reported. A plan whose runs would fail or wait
 * (`MigrationPlan.runBlocker`: a stage Agent with no Model, several, or a
 * required parameter without a default; or the plan not Ready, which is also
 * how a stage Agent whose Model is not Ready shows) does not turn Run off here:
 * the dialog opens, holds Run and says why. A Model that is Ready but not
 * verified (its check skipped) blocks nowhere: runs can use it, and the plan's
 * Models check still warns. `canEditPlans` adds the edit fix only for a user
 * who can take it. Without `targetProfilePlans` the server reports neither
 * target profiles nor applications, so a plan has no applications of its own to
 * run: after the stages, the reason points to the Application inventory, where
 * a run chooses its applications and then the plan.
 */
export const getRunBlocker = (
  plan: MigrationPlan,
  canEditPlans: boolean,
  t: TFunction
): string | undefined => {
  const knowsUsage = capabilities.targetProfilePlans;
  // Unknown paths (not reported) are not "not assigned": the
  // applications check below says what is unknown.
  if (knowsUsage && plan.migrationPaths?.length === 0) {
    return t("agentic.plan.runBlocked.notAssigned");
  }
  if (plan.stages.length === 0) {
    // The edit fix only for a user who can take it (a managed plan's Edit is off).
    return canEditPlans && !plan.operatorManaged
      ? t("agentic.plan.runBlocked.noStagesEdit")
      : t("agentic.plan.runBlocked.noStages");
  }
  if (!knowsUsage) {
    return t("agentic.plan.runBlocked.fromApplications");
  }
  const impact = plan.applicationImpact;
  if (impact?.matching === 0 || impact?.applications?.length === 0) {
    return t("agentic.plan.runBlocked.noApplications");
  }
  if (impact?.applications == null) {
    return t("agentic.plan.runBlocked.unavailable");
  }
  return undefined;
};

/**
 * The applications the Run migration plan dialog preselects when opened
 * from `plan`: the plan's own. Without `targetProfilePlans` Run is off on the
 * plans pages (`getRunBlocker`), so the dialog never opens with none.
 */
export const runApplicationsOf = (plan: MigrationPlan): HubRef[] =>
  plan.applicationImpact?.applications ?? [];

/**
 * The fixed plan the Run migration plan dialog runs when opened from `plan`,
 * with its target profile only when exactly one uses it: with several, each
 * application runs on its own.
 */
export const preflightPlanOf = (plan: MigrationPlan): PreflightFixedPlan => ({
  id: plan.id,
  name: plan.name,
  targetProfile:
    plan.migrationPaths?.length === 1
      ? plan.migrationPaths[0].targetProfile.name
      : undefined,
});
