import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, PageSection, Tooltip } from "@patternfly/react-core";

import { PlanRun } from "@app/agentic";
import { BreadcrumbEntry, breadcrumbTo } from "@app/hooks/useBreadcrumbs";

import { DetailSection, SectionEmpty } from "../../components/detail-section";
import { PlanRunsTable } from "../../components/plan-runs-table";

export interface PlanRunsTabProps {
  planRuns: PlanRun[];
  isLoading: boolean;
  fetchError: unknown;
  /** Reads the runs again (the error row's Try again). */
  onRetry: () => void;
  /** The trail links from this page carry. */
  planChildCrumbs: BreadcrumbEntry[];
  /** Opens Run migration plan on the plan; undefined without the run scope. */
  runPlan?: () => void;
  /** Why the plan cannot run, or undefined when it can. */
  runBlockedReason?: string;
}

/**
 * The plan page's Runs tab: the plan's runs (under an alert when a refresh
 * failed), the table's spinner and error rows while they load or fail, or
 * one sentence with Run migration plan when there are none.
 */
export const PlanRunsTab: React.FC<PlanRunsTabProps> = ({
  planRuns,
  isLoading,
  fetchError,
  onRetry,
  planChildCrumbs,
  runPlan,
  runBlockedReason,
}) => {
  const { t } = useTranslation();
  const linkTo = (pathname: string, search = "") =>
    breadcrumbTo(pathname, search, planChildCrumbs);
  return (
    <PageSection hasBodyWrapper={false}>
      {isLoading || (fetchError != null && planRuns.length === 0) ? (
        // The spinner and error rows of the table.
        <DetailSection title={t("agentic.planDetail.runsTitleEmpty")}>
          <PlanRunsTable
            runs={[]}
            isLoading={isLoading}
            fetchError={fetchError}
            onRetry={onRetry}
            showPlan={false}
            linkTo={linkTo}
          />
        </DetailSection>
      ) : planRuns.length === 0 ? (
        <DetailSection title={t("agentic.planDetail.runsTitleEmpty")}>
          <SectionEmpty
            action={
              runPlan == null ? undefined : runBlockedReason != null ? (
                <Tooltip content={runBlockedReason}>
                  <Button variant="link" isInline isAriaDisabled>
                    {t("agentic.execution.startMigration")}
                  </Button>
                </Tooltip>
              ) : (
                <Button variant="link" isInline onClick={runPlan}>
                  {t("agentic.execution.startMigration")}
                </Button>
              )
            }
          >
            {t("agentic.planDetail.runsEmptyDescription")}
          </SectionEmpty>
        </DetailSection>
      ) : (
        <DetailSection
          title={t("agentic.planDetail.runsTitle", {
            count: planRuns.length,
          })}
          description={t("agentic.planDetail.runsDescription")}
        >
          <PlanRunsTable
            runs={planRuns}
            fetchError={fetchError}
            onRetry={onRetry}
            showPlan={false}
            linkTo={linkTo}
          />
        </DetailSection>
      )}
    </PageSection>
  );
};
