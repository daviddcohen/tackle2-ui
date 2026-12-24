import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { Content, PageSection } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { Agent } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { PageHeader } from "@app/components/PageHeader";
import {
  DetailTabPanel,
  DetailTabs,
  EntityDetailActions,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { useFormModalState } from "@app/hooks/useFormModalState";
import { useUrlTab } from "@app/hooks/useUrlTab";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteAgentMutation,
  useFetchAgentById,
  useFetchMigrationPlans,
  useFetchModels,
  useFetchPlanAgentUses,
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

  const {
    agent: lastAgent,
    isLoading,
    fetchError,
    isNotFound,
    refetch,
  } = useFetchAgentById(agentId);
  const {
    migrationPlans,
    isSuccess: hasPlans,
    isLoading: isLoadingPlans,
    fetchError: plansError,
  } = useFetchMigrationPlans();
  // Every plan on the Hub, for Delete: the plans list leaves some out.
  const { planAgentUses, isSuccess: hasPlanAgentUses } =
    useFetchPlanAgentUses();
  const {
    models,
    isLoading: isLoadingGateways,
    fetchError: modelsError,
  } = useFetchModels();

  const [activeTab, setActiveTab] = useUrlTab<AgentDetailTab>(
    AGENT_DETAIL_TABS,
    "details"
  );

  const [editModal, setEditModal, editFormKey] = useFormModalState<true>();
  const isEditOpen = editModal !== null;
  const { requestDelete, deleteDialog, isDeleting } =
    useDeleteWithConfirm<Agent>({
      useDeleteMutation: useDeleteAgentMutation,
      title: t("agentic.agent.deleteTitle"),
      message: (item) =>
        t("agentic.agent.deleteDescription", { agent: item.name }),
      deletedMessage: t("agentic.agent.deleted"),
      onDeleted: () => navigate(DevPaths.agents),
    });

  // Somebody else deleted the agent. An open form keeps what was typed, and
  // this page's own delete goes to the list.
  const agent =
    isNotFound && !isEditOpen && !isTestOpen && !isDeleting
      ? undefined
      : lastAgent;

  const plansUsingAgent = agent
    ? getPlansUsingAgent(agent.id, migrationPlans)
    : [];

  const breadcrumbs = [
    { title: t("sidebar.agents"), path: DevPaths.agents },
    { title: agent?.name ?? t("terms.agent") },
  ];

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
        error={fetchError}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={agent.name}
          description={
            capabilities.entityDescriptions && agent.description ? (
              <Content component="p">{agent.description}</Content>
            ) : undefined
          }
          breadcrumbs={breadcrumbs}
          btnActions={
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
                agent.id,
                hasPlanAgentUses ? planAgentUses : undefined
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

      <DetailTabs
        prefix={TAB_PREFIX}
        activeKey={activeTab}
        onSelect={setActiveTab}
        ariaLabel={t("agentic.agentDetail.tabsLabel")}
        tabs={[
          { key: "details", title: t("agentic.agentDetail.tabDetails") },
          { key: "runs", title: t("agentic.agentDetail.tabRuns") },
        ]}
      />

      <DetailTabPanel
        prefix={TAB_PREFIX}
        eventKey="details"
        activeKey={activeTab}
      >
        <PageSection hasBodyWrapper={false}>
          <AgentDetailsTab
            agent={agent}
            gateways={models}
            isGatewayUnavailable={modelsError != null && models.length === 0}
            isGatewayLoading={isLoadingGateways}
            plansUsingAgent={plansUsingAgent}
            isLoadingPlans={isLoadingPlans}
            plansError={hasPlans ? null : plansError}
          />
        </PageSection>
      </DetailTabPanel>

      <DetailTabPanel prefix={TAB_PREFIX} eventKey="runs" activeKey={activeTab}>
        <PageSection hasBodyWrapper={false}>
          <AgentRunsTab
            agentId={agent.id}
            canTestAgent={canTestAgents}
            onStartTest={() => setIsTestOpen(true)}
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
