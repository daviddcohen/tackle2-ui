import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { Content, PageSection } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { ResolvePlanSkillsRequest, planStagesInOrder } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { adminViewScopes } from "@app/auth/roles-to-scopes";
import { PageHeader } from "@app/components/PageHeader";
import { AgenticFetchAlert } from "@app/components/agentic-fetch-error";
import {
  DetailTabPanel,
  DetailTabs,
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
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

import { useRunMigrationPlanDialog } from "../../components/run-migration-plan/run-migration-plan-dialog";
import {
  getPlanDeleteBlocker,
  useDeletePlanDialog,
} from "../components/plan-delete";
import { getRunBlocker } from "../components/plan-run-blocker";
import { useLoadedAgentsAndModels } from "../components/use-loaded-agents-and-models";
import { PlanWizard } from "../plan-wizard/plan-wizard";

import { PlanDetailsTab } from "./plan-details-tab";
import { PlanRunsTab } from "./plan-runs-tab";
import { PlanSkillsTab } from "./plan-skills-tab";
import { PlanTargetProfilesTab } from "./plan-target-profiles-tab";

const PLAN_DETAIL_TABS = [
  "details",
  "target-profiles",
  "skills",
  "runs",
] as const;
type PlanDetailTab = (typeof PLAN_DETAIL_TABS)[number];

const tabTitleKeys: Record<PlanDetailTab, string> = {
  details: "agentic.planDetail.tabDetails",
  "target-profiles": "agentic.planDetail.tabTargetProfiles",
  skills: "agentic.planDetail.tabSkills",
  runs: "agentic.planDetail.tabRuns",
};

const PANEL_PREFIX = "plan-detail";

const PlanDetailsPage: React.FC = () => {
  const { t } = useTranslation();
  const canManagePlans = useHasSomeScopes(agenticWorkflowsWriteScopes);
  const canOpenAdministration = useHasSomeScopes(adminViewScopes);
  // Architects cannot open the Models page, so they get no link to it.
  const canReadModels = useHasSomeScopes(agenticGatewaysReadScopes);
  const canViewModels = canOpenAdministration && canReadModels;
  const navigate = useNavigate();
  const { planId = "" } = useParams<"planId">();
  const {
    migrationPlan: lastPlan,
    isLoading,
    fetchError,
    isNotFound,
    refetch,
  } = useFetchMigrationPlanById(planId);
  const [isEditOpen, setIsEditOpen] = React.useState(false);
  const {
    requestDelete,
    dialog: deleteDialog,
    isDeleting,
  } = useDeletePlanDialog(() => navigate(DevPaths.migrationPlans));
  const runDialog = useRunMigrationPlanDialog();
  // The Runs tab has a run dialog of its own, for Run again.
  const [isRunAgainOpen, setIsRunAgainOpen] = React.useState(false);
  // A plan that was deleted elsewhere reads as not found. While a form is open
  // the page stays, because the user would lose what they typed. It also stays
  // while its own delete runs, because it then opens the list of plans.
  const migrationPlan =
    isNotFound &&
    !isEditOpen &&
    runDialog.modal == null &&
    !isRunAgainOpen &&
    !isDeleting
      ? undefined
      : lastPlan;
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
  } = useFetchPlanRuns({ planId });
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
              ? migrationPlan.migrationPaths?.map(({ targetProfile }) => ({
                  id: targetProfile.id,
                }))
              : undefined,
            excludedSkills: (migrationPlan.excludedSkills ?? []).map(
              (skill) => ({ id: skill.id })
            ),
          },
    [migrationPlan]
  );
  const skillsQuery = useResolvePlanSkills(skillsRequest);

  const tabs = PLAN_DETAIL_TABS.filter(
    (tab) => tab !== "target-profiles" || capabilities.targetProfilePlans
  );
  const [activeTab, setActiveTab] = useUrlTab(tabs, "details");
  // Focus moves to the tab, so that a keyboard or screen reader user lands
  // where the content changed.
  const openTargetProfilesTab = () => {
    setActiveTab("target-profiles");
    document
      .querySelector<HTMLElement>(
        `[role="tab"][aria-controls="${tabPanelId(PANEL_PREFIX, "target-profiles")}"]`
      )
      ?.focus();
  };

  const breadcrumbs = [
    { title: t("sidebar.plans"), path: DevPaths.migrationPlans },
    { title: migrationPlan?.name ?? t("agentic.entity.migrationPlan") },
  ];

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

  const runBlockedReason = getRunBlocker(migrationPlan, t);
  const runPlan =
    runDialog.open != null
      ? () =>
          runDialog.open?.(undefined, {
            plan: { id: migrationPlan.id, name: migrationPlan.name },
          })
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

      {/* A failed refresh keeps the plan that was read before, under this
          alert. */}
      {fetchError != null && (
        <PageSection hasBodyWrapper={false}>
          <AgenticFetchAlert
            title={t("agentic.fetchError.staleTitle")}
            error={fetchError}
            onRetry={() => {
              void refetch();
              if (runsFetchError != null) void refetchRuns();
            }}
          />
        </PageSection>
      )}

      <DetailTabs
        prefix={PANEL_PREFIX}
        activeKey={activeTab}
        onSelect={setActiveTab}
        ariaLabel={t("agentic.planDetail.tabsLabel")}
        tabs={tabs.map((key) => ({ key, title: t(tabTitleKeys[key]) }))}
      />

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
          onOpenTargetProfiles={openTargetProfilesTab}
        />
      </DetailTabPanel>

      {tabs.includes("target-profiles") && (
        <DetailTabPanel
          prefix={PANEL_PREFIX}
          eventKey="target-profiles"
          activeKey={activeTab}
        >
          <PlanTargetProfilesTab
            migrationPaths={migrationPlan.migrationPaths}
            onEdit={migrationPlan.operatorManaged ? undefined : onEdit}
          />
        </DetailTabPanel>
      )}

      <DetailTabPanel
        prefix={PANEL_PREFIX}
        eventKey="skills"
        activeKey={activeTab}
      >
        <PlanSkillsTab skillsQuery={skillsQuery} />
      </DetailTabPanel>

      <DetailTabPanel
        prefix={PANEL_PREFIX}
        eventKey="runs"
        activeKey={activeTab}
      >
        <PlanRunsTab
          planRuns={planRuns}
          isLoading={isLoadingRuns}
          // While runs are still listed the page's own alert is enough.
          fetchError={
            fetchError != null && planRuns.length > 0 ? null : runsFetchError
          }
          onRetry={() => void refetchRuns()}
          runPlan={runPlan}
          runBlockedReason={runBlockedReason}
          onRunDialogChange={setIsRunAgainOpen}
        />
      </DetailTabPanel>

      <PlanWizard
        isOpen={isEditOpen}
        plan={migrationPlan}
        onClose={() => setIsEditOpen(false)}
      />
      {deleteDialog}
      {runDialog.modal}
    </>
  );
};

export default PlanDetailsPage;
