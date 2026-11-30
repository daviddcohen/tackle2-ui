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
import { Agent } from "@app/agentic";
import { useHasSomeScopes } from "@app/auth";
import { PageHeader } from "@app/components/PageHeader";
import {
  DetailTabPanel,
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { useEntityBreadcrumbs } from "@app/hooks/useEntityBreadcrumbs";
import { useFormModalState } from "@app/hooks/useFormModalState";
import { tabPanelId, useUrlTab } from "@app/hooks/useUrlTab";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteAgentMutation,
  useFetchAgentById,
  useFetchAgentTestRuns,
  useFetchMigrationPlans,
  useFetchModels,
  useFetchPlanRuns,
} from "@app/queries/agentic";
import {
  agenticAgentRunsCreateScopes,
  agenticAgentsWriteScopes,
} from "@app/scopes";

import {
  getPlansUsingAgent,
  useAgentDeleteBlockedReason,
} from "../agent-usage";
import { AgentFormModal } from "../components/agent-form-modal";
import { AgentTestModal } from "../components/agent-test-modal";

import { AgentDetailsTab } from "./agent-details-tab";
import { AgentRunsTab } from "./agent-runs-tab";

const AGENT_DETAIL_TABS = ["details", "runs"] as const;
type AgentDetailTab = (typeof AGENT_DETAIL_TABS)[number];
const TAB_PREFIX = "agent-detail";

const AgentDetail: React.FC = () => {
  const { t } = useTranslation();
  const { agentId = "" } = useParams<"agentId">();
  const navigate = useNavigate();
  const canManageAgents = useHasSomeScopes(agenticAgentsWriteScopes);
  const canTestAgents = useHasSomeScopes(agenticAgentRunsCreateScopes);
  const deleteBlockedReason = useAgentDeleteBlockedReason();
  const [isTestOpen, setIsTestOpen] = React.useState(false);

  const { agent, isLoading, fetchError, isNotFound } =
    useFetchAgentById(agentId);
  const {
    migrationPlans,
    isSuccess: hasPlans,
    isLoading: isLoadingPlans,
    fetchError: plansError,
  } = useFetchMigrationPlans();
  const {
    models,
    isLoading: isLoadingGateways,
    fetchError: modelsError,
  } = useFetchModels();
  const {
    planRuns,
    isLoading: isLoadingPlanRuns,
    fetchError: planRunsError,
  } = useFetchPlanRuns();
  const {
    agentTestRuns,
    isLoading: isLoadingTestRuns,
    fetchError: testRunsError,
  } = useFetchAgentTestRuns(agentId);

  const [activeTab, setActiveTab] = useUrlTab<AgentDetailTab>(
    AGENT_DETAIL_TABS,
    "details"
  );

  const [editModal, setEditModal, editFormKey] = useFormModalState<true>();
  const isEditOpen = editModal !== null;
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<Agent>({
    useDeleteMutation: useDeleteAgentMutation,
    title: t("agentic.agent.deleteTitle"),
    message: (item) =>
      t("agentic.agent.deleteDescription", { agent: item.name }),
    deletedMessage: t("agentic.agent.deleted"),
    onDeleted: () => navigate(DevPaths.agents),
  });

  // Plans that use this agent in any stage
  const plansUsingAgent = agent
    ? getPlansUsingAgent(agent.id, migrationPlans)
    : [];

  const { breadcrumbs, linkCrumbs: agentChildCrumbs } = useEntityBreadcrumbs(
    agent?.name ?? t("agentic.entity.agent"),
    [{ title: t("sidebar.agents"), path: DevPaths.agents }]
  );

  if (agent == null) {
    if (isLoading) {
      return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
    }
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound={isNotFound || fetchError == null}
        notFoundTitle={t("agentic.agent.notFoundTitle")}
        notFoundBody={t("agentic.agent.notFoundBody")}
        backLabel={t("agentic.agent.backToAgents")}
        backPath={DevPaths.agents}
      />
    );
  }

  const panelId = (tab: AgentDetailTab) => tabPanelId(TAB_PREFIX, tab);

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={agent.name}
          description={
            agent.description ? (
              <Content component="p">{agent.description}</Content>
            ) : undefined
          }
          breadcrumbs={breadcrumbs}
          btnActions={
            // Each entry by its own scope; nothing left, no menu.
            <EntityDetailActions
              onEdit={canManageAgents ? () => setEditModal(true) : undefined}
              items={
                canTestAgents
                  ? [
                      {
                        key: "test",
                        label: t("agentic.agent.test"),
                        onClick: () => setIsTestOpen(true),
                      },
                    ]
                  : []
              }
              onDelete={
                canManageAgents ? () => requestDelete(agent) : undefined
              }
              deleteDisabledReason={deleteBlockedReason(
                hasPlans ? plansUsingAgent.length : undefined
              )}
              managedReason={
                agent.operatorManaged
                  ? t("agentic.common.managedByKonveyor")
                  : undefined
              }
            />
          }
        />
      </PageSection>

      <PageSection hasBodyWrapper={false} type="tabs">
        <Tabs
          activeKey={activeTab}
          onSelect={(_e, key) => setActiveTab(key)}
          tabListAriaLabel={t("agentic.agentDetail.tabsLabel")}
        >
          <Tab
            eventKey="details"
            id={panelId("details")}
            tabContentId={panelId("details")}
            title={
              <TabTitleText>{t("agentic.agentDetail.tabDetails")}</TabTitleText>
            }
          />
          <Tab
            eventKey="runs"
            id={panelId("runs")}
            tabContentId={panelId("runs")}
            title={
              <TabTitleText>{t("agentic.agentDetail.tabRuns")}</TabTitleText>
            }
          />
        </Tabs>
      </PageSection>

      <DetailTabPanel
        prefix={TAB_PREFIX}
        eventKey="details"
        activeKey={activeTab}
      >
        <PageSection hasBodyWrapper={false}>
          <AgentDetailsTab
            agent={agent}
            gateway={models.find((gateway) => gateway.id === agent.model.id)}
            isGatewayUnavailable={modelsError != null && models.length === 0}
            isGatewayLoading={isLoadingGateways}
            plansUsingAgent={plansUsingAgent}
            isLoadingPlans={isLoadingPlans}
            plansError={hasPlans ? null : plansError}
            linkCrumbs={agentChildCrumbs}
          />
        </PageSection>
      </DetailTabPanel>

      <DetailTabPanel prefix={TAB_PREFIX} eventKey="runs" activeKey={activeTab}>
        <PageSection hasBodyWrapper={false}>
          <AgentRunsTab
            agentId={agent.id}
            planRuns={planRuns}
            isLoadingPlanRuns={isLoadingPlanRuns}
            planRunsError={planRuns.length > 0 ? null : planRunsError}
            testRuns={agentTestRuns}
            isLoadingTestRuns={isLoadingTestRuns}
            testRunsError={agentTestRuns.length > 0 ? null : testRunsError}
            canTestAgent={canTestAgents}
            onStartTest={() => setIsTestOpen(true)}
            linkCrumbs={agentChildCrumbs}
          />
        </PageSection>
      </DetailTabPanel>

      <AgentFormModal
        agent={agent}
        isOpen={isEditOpen}
        formKey={editFormKey}
        onClose={() => setEditModal(null)}
      />

      <AgentTestModal
        target={isTestOpen ? { agent } : null}
        onClose={() => setIsTestOpen(false)}
      />

      {deleteDialog}
    </>
  );
};

export default AgentDetail;
