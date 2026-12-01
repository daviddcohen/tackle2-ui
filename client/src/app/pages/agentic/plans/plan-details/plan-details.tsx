import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import {
  Content,
  PageSection,
  Tab,
  TabTitleText,
  Tabs,
} from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { ResolvePlanSkillsRequest, planStagesInOrder } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { adminViewScopes } from "@app/auth/roles-to-scopes";
import { PageHeader } from "@app/components/PageHeader";
import {
  DetailTabPanel,
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
import { tabPanelId, useUrlTab } from "@app/hooks/useUrlTab";
import {
  useFetchMigrationPlanById,
  useFetchPlanRuns,
  useResolvePlanSkills,
} from "@app/queries/agentic";
import {
  agenticGatewaysReadScopes,
  agenticWorkflowsWriteScopes,
} from "@app/scopes";

import { useRunMigrationPlanLauncher } from "../../components/run-migration-plan/run-migration-plan-launcher";
import {
  getPlanDeleteBlocker,
  useDeletePlanDialog,
} from "../components/plan-delete";
import {
  getRunBlocker,
  preflightPlanOf,
  runApplicationsOf,
} from "../components/plan-run-blocker";
import { useLoadedAgentsAndModels } from "../components/use-loaded-agents-and-models";
import { PlanWizard } from "../plan-wizard/plan-wizard";

import { PlanDetailsTab } from "./plan-details-tab";
import { PlanRunsTab } from "./plan-runs-tab";

const PLAN_DETAIL_TABS = ["details", "runs"] as const;
type PlanDetailTab = (typeof PLAN_DETAIL_TABS)[number];

const tabTitleKeys: Record<PlanDetailTab, string> = {
  details: "agentic.planDetail.tabDetails",
  runs: "agentic.planDetail.tabRuns",
};

const PANEL_PREFIX = "plan-detail";
const panelId = (tab: PlanDetailTab) => tabPanelId(PANEL_PREFIX, tab);

const PlanDetailsPage: React.FC = () => {
  const { t } = useTranslation();
  const canManagePlans = useHasSomeScopes(agenticWorkflowsWriteScopes);
  const canOpenAdministration = useHasSomeScopes(adminViewScopes);
  // "View models" appears only for users who can open Models: the route
  // needs `adminViewScopes` (`Routes.tsx`) and the page reads gateways.
  // Architects hold neither admin view scope, so they get no link.
  const canReadModels = useHasSomeScopes(agenticGatewaysReadScopes);
  const canViewModels = canOpenAdministration && canReadModels;
  const navigate = useNavigate();
  const { planId = "" } = useParams<"planId">();
  const { migrationPlan, isLoading, fetchError, isNotFound, refetch } =
    useFetchMigrationPlanById(planId);
  const {
    agents,
    models,
    isLoading: isLoadingConfiguration,
  } = useLoadedAgentsAndModels();
  const {
    planRuns,
    isLoading: isLoadingRuns,
    fetchError: runsFetchError,
    refetch: refetchRuns,
  } = useFetchPlanRuns(planId);
  // The same server resolution the wizard shows, for the saved plan and its
  // exclusions. Without target profile plans no target profile uses it.
  const skillsRequest = React.useMemo<ResolvePlanSkillsRequest | undefined>(
    () =>
      migrationPlan == null
        ? undefined
        : {
            stages: planStagesInOrder(migrationPlan).map((stage) => ({
              agent: { id: stage.agent.id },
              name: stage.name,
            })),
            targetProfiles: capabilities.targetProfilePlans
              ? (migrationPlan.migrationPaths ?? []).map(
                  ({ targetProfile }) => ({ id: targetProfile.id })
                )
              : [],
            excludedSkills: (migrationPlan.excludedSkills ?? []).map(
              (skill) => ({ id: skill.id })
            ),
          },
    [migrationPlan]
  );
  const skillsQuery = useResolvePlanSkills(skillsRequest, {
    enabled: capabilities.planSkillResolve,
  });
  const [isEditOpen, setIsEditOpen] = React.useState(false);
  const { requestDelete, dialog: deleteDialog } = useDeletePlanDialog(() =>
    navigate(DevPaths.migrationPlans)
  );

  const [activeTab, setActiveTab] = useUrlTab(PLAN_DETAIL_TABS, "details");

  const { breadcrumbs, linkCrumbs: planChildCrumbs } = useBreadcrumbs(
    migrationPlan?.name ?? t("agentic.entity.migrationPlan"),
    [
      {
        title: t("sidebar.plans"),
        path: DevPaths.migrationPlans,
      },
    ]
  );
  const launcher = useRunMigrationPlanLauncher({ linkCrumbs: planChildCrumbs });

  if (migrationPlan == null) {
    if (isLoading) {
      return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
    }
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound={isNotFound || fetchError == null}
        notFoundTitle={t("agentic.plan.notFoundTitle")}
        notFoundBody={t("agentic.plan.notFoundBody")}
        backLabel={t("agentic.plan.backToPlans")}
        backPath={DevPaths.migrationPlans}
        error={fetchError}
        onRetry={() => void refetch()}
      />
    );
  }

  const runBlockedReason = getRunBlocker(migrationPlan, canManagePlans, t);
  // Runs the plan's own applications, the plan fixed (undefined without the run scope).
  const runPlan =
    launcher.open != null
      ? () =>
          launcher.open?.(
            runApplicationsOf(migrationPlan),
            preflightPlanOf(migrationPlan)
          )
      : undefined;
  const onEdit = canManagePlans ? () => setIsEditOpen(true) : undefined;

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={migrationPlan.name}
          breadcrumbs={breadcrumbs}
          description={
            capabilities.entityDescriptions && migrationPlan.description ? (
              <Content component="p">{migrationPlan.description}</Content>
            ) : undefined
          }
          btnActions={
            canManagePlans || runPlan != null ? (
              <EntityDetailActions
                items={
                  runPlan != null
                    ? [
                        {
                          key: "run",
                          label: t("agentic.execution.startMigration"),
                          onClick: runPlan,
                          disabledReason: runBlockedReason,
                        },
                      ]
                    : []
                }
                onEdit={onEdit}
                onDelete={
                  canManagePlans
                    ? () => requestDelete(migrationPlan)
                    : undefined
                }
                deleteDisabledReason={getPlanDeleteBlocker(migrationPlan, t)}
                managedReason={
                  migrationPlan.operatorManaged
                    ? t("agentic.common.managedByKonveyor")
                    : undefined
                }
              />
            ) : undefined
          }
        />
      </PageSection>

      <PageSection hasBodyWrapper={false} type="tabs">
        <Tabs
          activeKey={activeTab}
          onSelect={(_e, key) => setActiveTab(key)}
          tabListAriaLabel={t("agentic.planDetail.tabsLabel")}
        >
          {PLAN_DETAIL_TABS.map((tab) => (
            <Tab
              key={tab}
              eventKey={tab}
              id={panelId(tab)}
              tabContentId={panelId(tab)}
              title={<TabTitleText>{t(tabTitleKeys[tab])}</TabTitleText>}
            />
          ))}
        </Tabs>
      </PageSection>

      <DetailTabPanel
        prefix={PANEL_PREFIX}
        eventKey="details"
        activeKey={activeTab}
      >
        <PlanDetailsTab
          migrationPlan={migrationPlan}
          agents={agents}
          models={models}
          isLoadingConfiguration={isLoadingConfiguration}
          canViewModels={canViewModels}
          onEdit={onEdit}
          skillsQuery={skillsQuery}
          planChildCrumbs={planChildCrumbs}
          onShowRuns={() => setActiveTab("runs")}
        />
      </DetailTabPanel>

      <DetailTabPanel
        prefix={PANEL_PREFIX}
        eventKey="runs"
        activeKey={activeTab}
      >
        <PlanRunsTab
          planRuns={planRuns}
          isLoading={isLoadingRuns}
          fetchError={runsFetchError}
          onRetry={() => void refetchRuns()}
          planChildCrumbs={planChildCrumbs}
          runPlan={runPlan}
          runBlockedReason={runBlockedReason}
        />
      </DetailTabPanel>

      <PlanWizard
        isOpen={isEditOpen}
        plan={migrationPlan}
        onClose={() => setIsEditOpen(false)}
      />
      {deleteDialog}
      {launcher.modal}
    </>
  );
};

export default PlanDetailsPage;
