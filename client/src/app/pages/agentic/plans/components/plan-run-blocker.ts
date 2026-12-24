import { TFunction } from "i18next";

import { MigrationPlan } from "@app/agentic";

/**
 * Why the plan cannot run, or undefined when it can. A plan with a `runBlocker`
 * can still open the dialog, which says why it cannot run.
 */
export const getRunBlocker = (
  plan: MigrationPlan,
  t: TFunction
): string | undefined =>
  plan.stages.length === 0 ? t("agentic.plan.runBlocked.noStages") : undefined;
