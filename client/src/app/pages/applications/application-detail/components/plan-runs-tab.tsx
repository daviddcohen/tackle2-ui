import * as React from "react";

import { RunnableApplication, unlistedMigration } from "@app/agentic";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import { PlanRunsTable } from "@app/pages/agentic/components/plan-runs-table";
import { useRunMigrationPlanDialog } from "@app/pages/agentic/components/run-migration-plan/run-migration-plan-dialog";
import {
  useFetchApplicationMigrations,
  useFetchPlanRuns,
} from "@app/queries/agentic";

import { NoPlanRunsEmptyState, useRunOfferBlockedReason } from "./run-offer";

interface PlanRunsTabProps {
  applicationId: number;
  applicationName: string;
  application: RunnableApplication;
  onRunDialogChange?: (isOpen: boolean) => void;
}

export const PlanRunsTab: React.FC<PlanRunsTabProps> = ({
  applicationId,
  applicationName,
  application,
  onRunDialogChange,
}) => {
  const {
    planRuns: appRuns,
    isLoading,
    fetchError,
    refetch,
  } = useFetchPlanRuns({ applicationId });
  const runMigrationPlan = useRunMigrationPlanDialog({
    onOpenChange: onRunDialogChange,
  });
  // Only the empty state offers a run, so only it reads whether one is blocked.
  const isEmpty = !isLoading && appRuns.length === 0;
  const runOfferBlockedReason = useRunOfferBlockedReason(isEmpty);
  const { migrations, isLoading: isLoadingMigration } =
    useFetchApplicationMigrations(isEmpty ? [applicationId] : []);
  const blockedReason = runOfferBlockedReason(
    application,
    isLoadingMigration
      ? undefined
      : (migrations[applicationId] ?? unlistedMigration())
  );
  const canOffer =
    runMigrationPlan.open != null &&
    (blockedReason != null || !isLoadingMigration);

  if (isLoading) {
    return <AppPlaceholder />;
  }

  // Keep the dialog mounted so that a failed refresh does not lose what the
  // user typed.
  if (fetchError != null && appRuns.length === 0) {
    return (
      <>
        <AgenticFetchError error={fetchError} onRetry={() => void refetch()} />
        {runMigrationPlan.modal}
      </>
    );
  }

  return (
    <>
      {appRuns.length === 0 ? (
        <NoPlanRunsEmptyState
          headingLevel="h2"
          onRun={
            canOffer
              ? () =>
                  runMigrationPlan.open?.([
                    { id: applicationId, name: applicationName },
                  ])
              : undefined
          }
          blockedReason={blockedReason}
        />
      ) : (
        <PlanRunsTable
          runs={appRuns}
          scope="application"
          fetchError={fetchError}
          onRetry={() => void refetch()}
          onRunDialogChange={onRunDialogChange}
        />
      )}
      {runMigrationPlan.modal}
    </>
  );
};
