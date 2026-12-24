import { ApplicationMigrationView, PlanRun } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useFetchApplicationMigrations } from "@app/queries/agentic";

export interface RunOutcome {
  branchUrl?: string;
  failureDetails?: { summary?: string; evidence?: string[] };
}

/**
 * The application's view reports only its latest run, so any other run has no
 * outcome.
 */
export const runOutcome = (
  migration: ApplicationMigrationView | undefined,
  planRun: PlanRun | undefined
): RunOutcome => {
  if (
    migration == null ||
    planRun == null ||
    migration.planRun?.name !== planRun.name
  ) {
    return {};
  }
  const failedStage = migration.stages.find(
    (stage) => stage.phase === "Failed"
  );
  return {
    branchUrl:
      migration.result?.targetBranch === planRun.targetBranch
        ? migration.result?.branchUrl
        : undefined,
    // Without either, the alert shows the stage's own output.
    failureDetails:
      failedStage?.summary || failedStage?.evidence?.length
        ? { summary: failedStage.summary, evidence: failedStage.evidence }
        : undefined,
  };
};

export const useRunOutcome = (planRun: PlanRun | undefined): RunOutcome => {
  const applicationId = planRun?.application?.id;
  const { migrations } = useFetchApplicationMigrations(
    capabilities.applicationMigrations && applicationId != null
      ? [applicationId]
      : []
  );
  return runOutcome(
    applicationId != null ? migrations[applicationId] : undefined,
    planRun
  );
};
