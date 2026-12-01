import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import {
  Button,
  ButtonVariant,
  Content,
  PageSection,
  Skeleton,
  Toolbar,
  ToolbarContent,
  ToolbarGroup,
  ToolbarItem,
} from "@patternfly/react-core";
import {
  ActionsColumn,
  IAction,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import { Agent, MigrationPlan } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { ConditionalRender } from "@app/components/ConditionalRender";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { FilterToolbar, FilterType } from "@app/components/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { PageHeader } from "@app/components/PageHeader";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
  TableRowContentWithControls,
} from "@app/components/TableControls";
import {
  deleteActionProps,
  disabledActionProps,
} from "@app/components/action-props";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { LinkTarget, useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
import { useFormModalState } from "@app/hooks/useFormModalState";
import { rowActionsFocusProps } from "@app/pages/agentic/components/menu-return-focus";
import { NotReadyMarker } from "@app/pages/agentic/components/not-ready-marker";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteAgentMutation,
  useFetchAgents,
  useFetchMigrationPlans,
  useFetchModels,
  useFetchPlanAgentUses,
} from "@app/queries/agentic";
import {
  agenticAgentRunsCreateScopes,
  agenticAgentsWriteScopes,
} from "@app/scopes";

import { CountLink } from "../components/count-link";

import { useAgentSkillsSummary } from "./agent-skills-summary";
import { getPlansUsingAgent, useAgentDeleteBlockedReason } from "./agent-usage";
import { AgentFormModal } from "./components/agent-form-modal";
import { AgentModel } from "./components/agent-model";
import { AgentTestModal } from "./components/agent-test-modal";

type LinkTo = (pathname: string, search?: string) => LinkTarget;

/**
 * One skill and no collection is the skill's name; otherwise the count
 * summary opens the agent, whose Details tab lists them.
 */
const AgentSkillsCell: React.FC<{ agent: Agent; to: LinkTo }> = ({
  agent,
  to,
}) => {
  const { t } = useTranslation();
  const skillsSummary = useAgentSkillsSummary();
  const summary = skillsSummary(agent);
  if (summary == null) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  if (agent.skills.length === 1 && !agent.skillCollections?.length) {
    const [skill] = agent.skills;
    return (
      <Link {...to(generatePath(DevPaths.skillDetails, { skillId: skill.id }))}>
        {skill.name}
      </Link>
    );
  }
  return (
    <CountLink
      to={to(generatePath(DevPaths.agentDetails, { agentId: agent.id }))}
    >
      {summary}
    </CountLink>
  );
};

/**
 * Where the agent is used: one plan is its name, more are a count opening
 * the agent (its Details tab lists them). The plans come from a second
 * query, so the cell never says "None" before it has them.
 */
const AgentPlansCell: React.FC<{
  agent: Agent;
  plans: MigrationPlan[];
  isLoading: boolean;
  isError: boolean;
  to: LinkTo;
}> = ({ agent, plans, isLoading, isError, to }) => {
  const { t } = useTranslation();
  if (isLoading) {
    return <Skeleton screenreaderText={t("terms.loading")} />;
  }
  if (isError) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  if (plans.length === 0) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  if (plans.length === 1) {
    const [plan] = plans;
    return (
      <Link
        {...to(
          generatePath(DevPaths.migrationPlanDetails, { planId: plan.id })
        )}
      >
        {plan.name}
      </Link>
    );
  }
  return (
    <CountLink
      to={to(generatePath(DevPaths.agentDetails, { agentId: agent.id }))}
    >
      {t("agentic.agent.planCount", { count: plans.length })}
    </CountLink>
  );
};

export const AgentsPage: React.FC = () => {
  const { t } = useTranslation();
  const { to } = useBreadcrumbs(t("sidebar.agents"), []);
  const canManageAgents = useHasSomeScopes(agenticAgentsWriteScopes);
  const canTestAgents = useHasSomeScopes(agenticAgentRunsCreateScopes);
  const [agentToTest, setAgentToTest] = React.useState<Agent | null>(null);

  const [createUpdateModalState, setCreateUpdateModalState, formKey] =
    useFormModalState<"create" | Agent>();
  const isCreateUpdateModalOpen = createUpdateModalState !== null;
  const agentToUpdate =
    createUpdateModalState !== "create" ? createUpdateModalState : null;

  const createButtonRef = React.useRef<HTMLButtonElement>(null);
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<Agent>({
    useDeleteMutation: useDeleteAgentMutation,
    title: t("agentic.agent.deleteTitle"),
    message: (agent) =>
      t("agentic.agent.deleteDescription", { agent: agent.name }),
    deletedMessage: t("agentic.agent.deleted"),
    focusAfterDelete: createButtonRef,
  });

  const { agents, isFetching, fetchError, refetch } = useFetchAgents();
  // The agent under test as the list reads it now, so its readiness follows
  // the list (read again while an agent is not Ready) and Start releases.
  const currentAgentToTest =
    agentToTest != null
      ? (agents.find(({ id }) => id === agentToTest.id) ?? agentToTest)
      : null;
  const {
    migrationPlans,
    isLoading: isLoadingPlans,
    isSuccess: hasPlans,
  } = useFetchMigrationPlans();
  // Every plan on the Hub, for Delete: the plans list leaves some out.
  const { planAgentUses, isSuccess: hasPlanAgentUses } =
    useFetchPlanAgentUses();
  const {
    models,
    isLoading: isLoadingGateways,
    fetchError: modelsError,
  } = useFetchModels();
  const isGatewayUnavailable = modelsError != null && models.length === 0;

  const deleteBlockedReason = useAgentDeleteBlockedReason();
  const hasRowActions = canManageAgents || canTestAgents;

  /** Edit, Test agent, separator, Delete, each with its own scope. */
  const rowActions = (agent: Agent): IAction[] => {
    const managedReason = agent.operatorManaged
      ? t("agentic.common.managedByKonveyor")
      : undefined;
    const edit: IAction[] = canManageAgents
      ? [
          {
            title: t("actions.edit"),
            onClick: () => setCreateUpdateModalState(agent),
            ...disabledActionProps(
              managedReason,
              undefined,
              `agents-table-row-${agent.id}-edit`
            ),
          },
        ]
      : [];
    const test: IAction[] = canTestAgents
      ? [
          {
            title: t("agentic.agent.test"),
            onClick: () => setAgentToTest(agent),
          },
        ]
      : [];
    if (!canManageAgents) {
      return test;
    }
    return [
      ...edit,
      ...test,
      { isSeparator: true },
      {
        title: t("actions.delete"),
        onClick: () => requestDelete(agent),
        ...deleteActionProps(
          managedReason ??
            deleteBlockedReason(
              agent.id,
              hasPlanAgentUses ? planAgentUses : undefined
            ),
          `agents-table-row-${agent.id}-delete`
        ),
      },
    ];
  };

  // No Description column where the server stores no descriptions.
  const hasDescriptions = capabilities.entityDescriptions;
  const tableControls = useLocalTableControls({
    persistTo: "urlParams",
    persistenceKeyPrefix: "agents",
    tableName: "agents-table",
    idProperty: "id",
    dataNameProperty: "name",
    items: agents,
    columnNames: {
      name: t("terms.name"),
      description: t("terms.description"),
      model: t("agentic.agent.model"),
      skills: t("agentic.agent.skills"),
      plans: t("agentic.agent.migrationPlans"),
    },
    isFilterEnabled: true,
    isSortEnabled: true,
    isPaginationEnabled: true,
    hasActionsColumn: hasRowActions,
    filterCategories: [
      {
        categoryKey: "name",
        title: t("terms.name"),
        type: FilterType.search,
        placeholderText: t("agentic.agent.filterByName"),
        getItemValue: (item) => item?.name || "",
      },
    ],
    initialItemsPerPage: 10,
    sortableColumns: ["name", "model"],
    initialSort: { columnKey: "name", direction: "asc" },
    getSortValues: (item) => ({
      name: item.name,
      model: item.model.name,
    }),
    isLoading: isFetching,
  });

  const {
    currentPageItems,
    numRenderedColumns,
    propHelpers: {
      toolbarProps,
      filterToolbarProps,
      paginationToolbarItemProps,
      paginationProps,
      tableProps,
      getThProps,
      getTrProps,
      getTdProps,
    },
    expansionDerivedState: { isCellExpanded },
  } = tableControls;

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={t("agentic.agent.title")}
          description={
            <Content component="p">{t("agentic.agent.description")}</Content>
          }
          breadcrumbs={[]}
        />
      </PageSection>
      <PageSection hasBodyWrapper={false}>
        <ConditionalRender
          when={isFetching && !(agents || fetchError)}
          then={<AppPlaceholder />}
        >
          <div
            style={{
              backgroundColor:
                "var(--pf-t--global--background--color--primary--default)",
            }}
          >
            <Toolbar {...toolbarProps}>
              <ToolbarContent>
                <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
                <ToolbarGroup variant="action-group">
                  {canManageAgents && (
                    <ToolbarItem>
                      <Button
                        type="button"
                        id="create-agent"
                        ref={createButtonRef}
                        variant={ButtonVariant.primary}
                        onClick={() => setCreateUpdateModalState("create")}
                      >
                        {t("agentic.agent.create")}
                      </Button>
                    </ToolbarItem>
                  )}
                </ToolbarGroup>
                <ToolbarItem {...paginationToolbarItemProps}>
                  <SimplePagination
                    idPrefix="agents-table"
                    isTop
                    paginationProps={paginationProps}
                  />
                </ToolbarItem>
              </ToolbarContent>
            </Toolbar>
            <Table {...tableProps} aria-label={t("agentic.agent.tableLabel")}>
              <Thead>
                <Tr>
                  {/* The row actions header is the named one below, so the
                      helper adds no unnamed header of its own after it. */}
                  <TableHeaderContentWithControls
                    {...tableControls}
                    numColumnsAfterData={0}
                  >
                    <Th {...getThProps({ columnKey: "name" })} width={20} />
                    {hasDescriptions && (
                      <Th
                        {...getThProps({ columnKey: "description" })}
                        width={30}
                      />
                    )}
                    <Th {...getThProps({ columnKey: "model" })} />
                    <Th {...getThProps({ columnKey: "skills" })} />
                    {/* Wraps rather than truncates when the table is narrow. */}
                    <Th
                      {...getThProps({ columnKey: "plans" })}
                      modifier="wrap"
                    />
                    {hasRowActions && (
                      <Th screenReaderText={t("actions.rowActions")} />
                    )}
                  </TableHeaderContentWithControls>
                </Tr>
              </Thead>
              <ConditionalTableBody
                isLoading={isFetching}
                isError={!!fetchError}
                errorEmptyState={
                  <AgenticFetchError
                    error={fetchError}
                    onRetry={() => void refetch()}
                  />
                }
                isNoData={currentPageItems.length === 0}
                noDataEmptyState={
                  agents.length > 0 ? (
                    <NoDataEmptyState
                      title={t("message.noResultsFoundTitle")}
                      description={t("message.noResultsFoundBody")}
                    />
                  ) : (
                    <NoDataEmptyState
                      title={t("agentic.agent.emptyTitle")}
                      description={
                        canManageAgents
                          ? t("agentic.agent.emptyDescription")
                          : t("agentic.agent.emptyDescriptionReadOnly")
                      }
                      actions={
                        canManageAgents && (
                          <Button
                            variant={ButtonVariant.primary}
                            onClick={() => setCreateUpdateModalState("create")}
                          >
                            {t("agentic.agent.create")}
                          </Button>
                        )
                      }
                    />
                  )
                }
                numRenderedColumns={
                  hasDescriptions ? numRenderedColumns : numRenderedColumns - 1
                }
              >
                {currentPageItems?.map((agent, rowIndex) => (
                  <Tbody key={agent.id} isExpanded={isCellExpanded(agent)}>
                    <Tr {...getTrProps({ item: agent })}>
                      <TableRowContentWithControls
                        {...tableControls}
                        item={agent}
                        rowIndex={rowIndex}
                      >
                        <Td {...getTdProps({ columnKey: "name" })}>
                          <Link
                            {...to(
                              generatePath(DevPaths.agentDetails, {
                                agentId: agent.id,
                              })
                            )}
                          >
                            {agent.name}
                          </Link>
                          <NotReadyMarker
                            title={t("agentic.agent.notReadyTitle")}
                            readiness={agent.readiness}
                          />
                        </Td>
                        {hasDescriptions && (
                          <Td
                            modifier="truncate"
                            tooltip={agent.description}
                            {...getTdProps({ columnKey: "description" })}
                          >
                            {agent.description || (
                              <EmptyTextMessage message={t("terms.none")} />
                            )}
                          </Td>
                        )}
                        <Td
                          modifier="nowrap"
                          {...getTdProps({ columnKey: "model" })}
                        >
                          <AgentModel
                            model={agent.model}
                            gateway={models.find(
                              (gateway) => gateway.id === agent.model.id
                            )}
                            isGatewayUnavailable={isGatewayUnavailable}
                            isGatewayLoading={isLoadingGateways}
                          />
                        </Td>
                        <Td {...getTdProps({ columnKey: "skills" })}>
                          <AgentSkillsCell agent={agent} to={to} />
                        </Td>
                        <Td {...getTdProps({ columnKey: "plans" })}>
                          <AgentPlansCell
                            agent={agent}
                            plans={getPlansUsingAgent(agent.id, migrationPlans)}
                            isLoading={isLoadingPlans}
                            isError={!hasPlans && !isLoadingPlans}
                            to={to}
                          />
                        </Td>
                        {hasRowActions && (
                          <Td isActionCell>
                            <ActionsColumn
                              items={rowActions(agent)}
                              {...rowActionsFocusProps}
                            />
                          </Td>
                        )}
                      </TableRowContentWithControls>
                    </Tr>
                  </Tbody>
                ))}
              </ConditionalTableBody>
            </Table>
            <SimplePagination
              idPrefix="agents-table"
              isTop={false}
              paginationProps={paginationProps}
            />
          </div>
        </ConditionalRender>
      </PageSection>

      <AgentFormModal
        agent={agentToUpdate}
        isOpen={isCreateUpdateModalOpen}
        formKey={formKey}
        onClose={() => setCreateUpdateModalState(null)}
      />
      <AgentTestModal
        target={
          currentAgentToTest != null ? { agent: currentAgentToTest } : null
        }
        onClose={() => setAgentToTest(null)}
      />
      {deleteDialog}
    </>
  );
};

export default AgentsPage;
