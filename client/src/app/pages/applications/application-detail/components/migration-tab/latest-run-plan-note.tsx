import * as React from "react";
import { Trans } from "react-i18next";
import { Link } from "react-router-dom";

import { ApplicationMigrationView, EntityRef } from "@app/agentic";

import { planTo } from "./links";
import { runnablePaths } from "./migration-paths";
import { LinkTo } from "./types";

/**
 * The Latest plan run sentence when the latest run ran another plan than
 * the one the next run uses (the default path's), or, with several runnable
 * target profiles, a plan none of them uses. Undefined otherwise, and
 * without the run's plan: it is never guessed from the run name.
 */
export const latestRunPlanNote = (
  migration: ApplicationMigrationView,
  linkTo: LinkTo
): React.ReactNode | undefined => {
  const runPlan = migration.planRunPlan;
  if (runPlan == null) return undefined;
  const planLink = (plan: EntityRef) => <Link {...planTo(plan.id, linkTo)} />;
  const runnable = runnablePaths(migration);
  if (
    migration.plan == null &&
    runnable.length > 1 &&
    !runnable.some(({ plan }) => plan?.id === runPlan.id)
  ) {
    return (
      <Trans
        i18nKey="agentic.execution.latestRunUnusedPlan"
        values={{ plan: runPlan.name }}
        components={{ planLink: planLink(runPlan) }}
      />
    );
  }
  if (migration.plan != null && runPlan.id !== migration.plan.id) {
    // Names both plans, so the stages (the run's plan) and the Migration
    // plan fact (the plan the next run uses) do not read as one plan. The
    // Plan run fact below links the run.
    return (
      <Trans
        i18nKey="agentic.execution.latestRunOtherPlan"
        values={{ plan: runPlan.name, ownPlan: migration.plan.name }}
        components={{
          planLink: planLink(runPlan),
          ownPlanLink: planLink(migration.plan),
        }}
      />
    );
  }
  return undefined;
};
