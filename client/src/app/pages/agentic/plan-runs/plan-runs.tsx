import * as React from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { Button, PageSection } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { useHasSomeScopes } from "@app/auth";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { PageHeader } from "@app/components/PageHeader";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { useFetchPlanRuns } from "@app/queries/agentic";
import { agenticWorkflowRunsCreateScopes } from "@app/scopes";

import { PlanRunsTable } from "../components/plan-runs-table";

import { isFromStart } from "./plan-runs-paths";

const PlanRunsPage: React.FC = () => {
  const { t } = useTranslation();
  const { key, state } = useLocation();
  // PageHeader takes no ref.
  const headerRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const heading = headerRef.current?.querySelector("h1");
    if (heading == null || !isFromStart(state)) return;
    heading.tabIndex = -1;
    heading.focus();
  }, [key, state]);
  const canRunPlans = useHasSomeScopes(agenticWorkflowRunsCreateScopes);
  const inventoryLink = useLinkComponent(DevPaths.applications);

  const { planRuns, isLoading, fetchError, refetch } = useFetchPlanRuns({
    refreshIdle: true,
  });

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <div ref={headerRef}>
          <PageHeader title={t("agentic.planRun.title")} breadcrumbs={[]} />
        </div>
      </PageSection>
      <PageSection hasBodyWrapper={false}>
        <PlanRunsTable
          runs={planRuns}
          isLoading={isLoading}
          fetchError={fetchError}
          onRetry={() => void refetch()}
          emptyState={
            <NoDataEmptyState
              title={t("agentic.planRun.emptyTitle")}
              actions={
                canRunPlans && (
                  <Button variant="primary" component={inventoryLink}>
                    {t("agentic.planRun.goToApplicationInventory")}
                  </Button>
                )
              }
            />
          }
        />
      </PageSection>
    </>
  );
};

export default PlanRunsPage;
