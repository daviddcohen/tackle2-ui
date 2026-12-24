import * as React from "react";
import { PageSection } from "@patternfly/react-core";

import { PlanRun } from "@app/agentic";
import { NoPlanRunsEmptyState } from "@app/pages/applications/application-detail/components/run-offer";

import { PlanRunsTable } from "../../components/plan-runs-table";

export interface PlanRunsTabProps {
  planRuns: PlanRun[];
  isLoading: boolean;
  fetchError: unknown;
  onRetry: () => void;
  /** Undefined when the user may not run plans. */
  runPlan?: () => void;
  runBlockedReason?: string;
  onRunDialogChange?: (isOpen: boolean) => void;
}

export const PlanRunsTab: React.FC<PlanRunsTabProps> = ({
  planRuns,
  isLoading,
  fetchError,
  onRetry,
  runPlan,
  runBlockedReason,
  onRunDialogChange,
}) => (
  <PageSection hasBodyWrapper={false}>
    {!isLoading && fetchError == null && planRuns.length === 0 ? (
      <NoPlanRunsEmptyState
        headingLevel="h2"
        onRun={runPlan}
        blockedReason={runBlockedReason}
      />
    ) : (
      <PlanRunsTable
        runs={planRuns}
        scope="plan"
        isLoading={isLoading}
        fetchError={fetchError}
        onRetry={onRetry}
        onRunDialogChange={onRunDialogChange}
      />
    )}
  </PageSection>
);
