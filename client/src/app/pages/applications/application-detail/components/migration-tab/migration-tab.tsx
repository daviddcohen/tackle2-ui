import * as React from "react";
import { useTranslation } from "react-i18next";

import { getStageAttention, unlistedMigration } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import {
  AgenticFetchAlert,
  AgenticFetchError,
} from "@app/components/agentic-fetch-error";
import { DetailSections } from "@app/pages/agentic/components/detail-section";
import {
  runAgainOptions,
  useRunMigrationPlanDialog,
} from "@app/pages/agentic/components/run-migration-plan/run-migration-plan-dialog";
import { StageAttentionAlert } from "@app/pages/agentic/components/stage-attention-alert";
import { reviewStagePath } from "@app/pages/agentic/paths";
import { runOutcome } from "@app/pages/agentic/plan-runs/components/run-outcome";
import { useApproveStage } from "@app/pages/agentic/plan-runs/components/use-approve-stage";
import {
  useFetchApplicationMigrations,
  useFetchPlanRun,
} from "@app/queries/agentic";
import { agenticWorkflowRunsCreateScopes } from "@app/scopes";

import { DecoratedApplication } from "../../../useDecoratedApplications";
import { NoPlanRunsEmptyState, useRunOfferBlockedReason } from "../run-offer";

import { CommitsSection } from "./commits-section";
import { LATEST_PLAN_RUN_HEADING_ID, LatestPlanRun } from "./latest-plan-run";
import { MigrationFacts } from "./migration-facts";
import { MigrationPathsSection } from "./migration-paths-section";

interface MigrationTabProps {
  application: DecoratedApplication;
  applicationId: number;
  onRunDialogChange?: (isOpen: boolean) => void;
}

export const MigrationTab: React.FC<MigrationTabProps> = ({
  application,
  applicationId,
  onRunDialogChange,
}) => {
  const { t } = useTranslation();
  const canManageRun = useHasSomeScopes(agenticWorkflowRunsCreateScopes);

  const { migrations, isLoading, fetchError, refetch, hasMigrations } =
    useFetchApplicationMigrations([applicationId]);
  // With `applicationMigrations`, the Hub may leave out an application that
  // has not run.
  const migration = migrations[applicationId] ?? unlistedMigration();

  const {
    planRun,
    agentRuns,
    agentRunsLoading,
    agentRunsFetchError,
    isLoading: isLoadingRun,
  } = useFetchPlanRun(migration.planRun?.name);
  const { approve, reject, isApproving } = useApproveStage(planRun);
  const runMigrationPlan = useRunMigrationPlanDialog({
    onOpenChange: onRunDialogChange,
  });
  const runOfferBlockedReason = useRunOfferBlockedReason();
  // After a failed run the dialog opens with the choices of that run.
  const rerun =
    (migration.runPhase ?? planRun?.status) === "Failed" && planRun != null
      ? runAgainOptions([planRun])
      : undefined;
  const openRunMigrationPlan =
    runMigrationPlan.open != null
      ? () =>
          runMigrationPlan.open?.(
            [{ id: applicationId, name: application.name }],
            rerun
          )
      : undefined;

  if (isLoading || isLoadingRun) {
    // Keep the dialog mounted when another run becomes the latest, so that the
    // user does not lose what they typed.
    return (
      <>
        <AppPlaceholder />
        {runMigrationPlan.modal}
      </>
    );
  }

  if (fetchError != null && !hasMigrations) {
    return (
      <AgenticFetchError error={fetchError} onRetry={() => void refetch()} />
    );
  }
  const staleAlert = fetchError != null && (
    <AgenticFetchAlert
      title={t("agentic.fetchError.staleTitle")}
      error={fetchError}
      onRetry={() => void refetch()}
    />
  );

  const hasRun = migration.planRun != null;
  const blockedReason = runOfferBlockedReason(application, migration);

  const { branchUrl, failureDetails } = runOutcome(migration, planRun);
  const attention = planRun && getStageAttention(planRun);
  const runAlert =
    planRun != null && attention != null ? (
      <StageAttentionAlert
        attention={attention}
        planRun={planRun}
        reviewStageTo={(stageRun) => reviewStagePath(planRun.name, stageRun)}
        onApprove={canManageRun ? approve : undefined}
        onReject={canManageRun ? reject : undefined}
        isDeciding={isApproving}
        // The decision removes the focused button. Move focus to the heading,
        // so that a keyboard user keeps their place.
        onDecided={() =>
          document.getElementById(LATEST_PLAN_RUN_HEADING_ID)?.focus()
        }
        onRunMigrationPlan={openRunMigrationPlan}
        failureDetails={failureDetails}
        restartBlockedReason={blockedReason}
      />
    ) : undefined;

  return (
    <>
      <DetailSections>
        {staleAlert}
        <MigrationFacts
          migration={migration}
          archetypes={application.archetypes ?? []}
          hasRun={hasRun}
        />
        <LatestPlanRun
          runName={migration.planRun?.name}
          planRun={planRun}
          agentRuns={{
            agentRuns,
            isLoading: agentRunsLoading,
            isUnavailable: agentRunsFetchError != null,
          }}
          alert={runAlert}
          branchUrl={branchUrl}
        >
          {!hasRun && (
            <NoPlanRunsEmptyState
              headingLevel="h3"
              onRun={openRunMigrationPlan}
              blockedReason={blockedReason}
            />
          )}
        </LatestPlanRun>
        {migration.result && <CommitsSection result={migration.result} />}
        {capabilities.targetProfilePlans && (
          <MigrationPathsSection
            paths={migration.migrationPaths}
            archetypes={application.archetypes ?? []}
          />
        )}
      </DetailSections>

      {runMigrationPlan.modal}
    </>
  );
};
