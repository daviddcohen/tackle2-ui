import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@patternfly/react-core";

import { getMigrationDisplayStatus } from "@app/agentic";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import { BreadcrumbEntry, breadcrumbTo } from "@app/hooks/useBreadcrumbs";
import {
  DetailSection,
  DetailSections,
  SectionEmpty,
} from "@app/pages/agentic/components/detail-section";
import { PlanRunsTable } from "@app/pages/agentic/components/plan-runs-table";
import { useRunMigrationPlanLauncher } from "@app/pages/agentic/components/run-migration-plan/run-migration-plan-launcher";
import {
  useFetchApplicationMigrations,
  useFetchPlanRuns,
} from "@app/queries/agentic";

interface PlanRunsTabProps {
  applicationId: number;
  applicationName: string;
  linkCrumbs: BreadcrumbEntry[];
}

/**
 * The plan runs that include the application: the shared
 * plan runs table under "Plan runs (n)", or a one-sentence empty section that
 * offers to run the migration plan when the application is
 * ready to start, like the Migration tab. A blocked or unconfigured
 * application says why on its Migration tab, so the offer would lead nowhere.
 */
export const PlanRunsTab: React.FC<PlanRunsTabProps> = ({
  applicationId,
  applicationName,
  linkCrumbs,
}) => {
  const { t } = useTranslation();
  const {
    planRuns: appRuns,
    isLoading,
    fetchError,
    refetch,
  } = useFetchPlanRuns(undefined, { applicationId });
  const runMigrationPlan = useRunMigrationPlanLauncher({
    applications: [{ id: applicationId, name: applicationName }],
    linkCrumbs,
  });

  const migrationsQuery = useFetchApplicationMigrations([applicationId]);
  // A status read earlier wins over a failed refresh. When it was never read
  // (the request failed), the dialog reads it and reports a blocked
  // application itself; a missing entry in a good answer means no plan.
  const migration = migrationsQuery.migrations[applicationId];
  const canStart =
    runMigrationPlan.open != null &&
    (migration != null
      ? getMigrationDisplayStatus(migration) === "preflightReady"
      : migrationsQuery.fetchError != null);

  // The empty section's offer depends on the status: wait for it too, so the
  // link never appears after the section has drawn.
  if (isLoading || migrationsQuery.isLoading) {
    return <AppPlaceholder />;
  }

  // Runs read before stay listed through a failed refresh, under the
  // table's alert.
  if (fetchError != null && appRuns.length === 0) {
    return (
      <AgenticFetchError error={fetchError} onRetry={() => void refetch()} />
    );
  }

  return (
    <>
      <DetailSections>
        {appRuns.length === 0 ? (
          <DetailSection title={t("agentic.applicationDetail.tabPlanRuns")}>
            <SectionEmpty
              action={
                canStart ? (
                  <Button
                    variant="link"
                    isInline
                    onClick={() => runMigrationPlan.open?.(undefined)}
                  >
                    {t("agentic.execution.startMigration")}
                  </Button>
                ) : undefined
              }
            >
              {t("agentic.applicationDetail.planRunsEmpty")}
            </SectionEmpty>
          </DetailSection>
        ) : (
          <DetailSection
            title={t("agentic.applicationDetail.planRunsTitle", {
              count: appRuns.length,
            })}
            description={t("agentic.applicationDetail.planRunsDescription")}
          >
            <PlanRunsTable
              runs={appRuns}
              fetchError={fetchError}
              onRetry={() => void refetch()}
              linkTo={(pathname, search = "") =>
                breadcrumbTo(pathname, search, linkCrumbs)
              }
              currentApplicationId={applicationId}
            />
          </DetailSection>
        )}
      </DetailSections>
      {runMigrationPlan.modal}
    </>
  );
};
