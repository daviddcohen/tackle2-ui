import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import {
  Button,
  ButtonVariant,
  Content,
  Flex,
  FlexItem,
  PageSection,
  Toolbar,
  ToolbarContent,
  ToolbarGroup,
  ToolbarItem,
  Tooltip,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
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

import { AdminPaths, DevPaths } from "@app/Paths";
import { AgentModelUse, ModelProjection } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { ConditionalRender } from "@app/components/ConditionalRender";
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
import { useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
import { useFormModalState } from "@app/hooks/useFormModalState";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { VerificationStatusText } from "@app/pages/agentic/components/agentic-status";
import { FormModal } from "@app/pages/agentic/components/form-modal";
import { rowActionsFocusProps } from "@app/pages/agentic/components/menu-return-focus";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteModelMutation,
  useFetchAgentModelUses,
  useFetchModels,
  useFetchProviders,
} from "@app/queries/agentic";
import { agenticGatewaysWriteScopes } from "@app/scopes";

import { DefaultModelLabel } from "./components/default-model-label";
import { ModelForm } from "./components/model-form";
import { modelProviderLabel } from "./components/provider-catalog";
import { verificationStatusText } from "./components/status-text";
import { useSetDefaultModel } from "./components/use-set-default-model";
import { UsedByPopover } from "./components/used-by-popover";

const ModelsPage: React.FC = () => {
  const { t } = useTranslation();
  const canManageModels = useHasSomeScopes(agenticGatewaysWriteScopes);
  // Creating a Model's Gateway needs a credential the Hub can store and an
  // endpoint, which comes from the chosen Provider: without either a create
  // cannot succeed, so it is not offered.
  const canCreateModels =
    canManageModels && capabilities.modelCredentials && capabilities.providers;
  const hasDefault = capabilities.defaultModel;
  const { models, isFetching, isLoading, fetchError, refetch } =
    useFetchModels();
  // Usage comes from every Agent's gateways, those the Agents list leaves out
  // too: never "Not used" or an enabled Delete before it succeeded.
  const {
    agentModelUses,
    isSuccess: isAgentsLoaded,
    fetchError: agentsError,
  } = useFetchAgentModelUses();
  // Every model needs a provider: only a loaded, empty list says so. Without
  // Provider resources there is no providers step to offer.
  const {
    providers,
    isLoading: isLoadingProviders,
    fetchError: providersError,
  } = useFetchProviders();
  const hasNoProviders =
    capabilities.providers &&
    !isLoadingProviders &&
    !providersError &&
    providers.length === 0;
  // An empty model list offers its next step only once that count is known.
  const isEmptyStateWaiting =
    canCreateModels &&
    capabilities.providers &&
    models.length === 0 &&
    isLoadingProviders;
  const providersLink = useLinkComponent(AdminPaths.providers);
  // Agent links from the Used by popover return here.
  const { to } = useBreadcrumbs(t("sidebar.models"), []);
  const [modalState, setModalState, formKey] = useFormModalState<
    "create" | ModelProjection
  >();
  const modelToEdit = modalState === "create" ? null : modalState;
  const isDefault = (model: ModelProjection) =>
    hasDefault && model.isOrganizationDefault;
  const { requestSetDefault, setDefaultDialog } = useSetDefaultModel(
    models.find(isDefault)
  );

  const createButtonRef = React.useRef<HTMLButtonElement>(null);
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<ModelProjection>(
    {
      useDeleteMutation: useDeleteModelMutation,
      title: t("agentic.model.deleteTitle"),
      message: (model) => t("agentic.model.deleteBody", { model: model.name }),
      deletedMessage: t("agentic.model.deleted"),
      focusAfterDelete: createButtonRef,
    }
  );

  const tableControls = useLocalTableControls({
    persistTo: "urlParams",
    persistenceKeyPrefix: "models",
    tableName: "models-table",
    idProperty: "id",
    dataNameProperty: "name",
    items: models,
    columnNames: {
      name: t("terms.name"),
      provider: t("agentic.model.provider"),
      model: t("agentic.model.modelId"),
      status: t("agentic.model.status"),
      usage: t("agentic.model.usage"),
    },
    isFilterEnabled: true,
    isSortEnabled: true,
    isPaginationEnabled: true,
    // No actions column at all for a user who has no actions.
    hasActionsColumn: canManageModels,
    filterCategories: [
      {
        categoryKey: "name",
        title: t("terms.name"),
        type: FilterType.search,
        placeholderText: t("agentic.model.filterByName"),
        getItemValue: (item) => item?.name || "",
      },
    ],
    initialItemsPerPage: 10,
    // Status sorts as on Model providers (same column, same behavior).
    sortableColumns: ["name", "provider", "model", "status"],
    initialSort: { columnKey: "name", direction: "asc" },
    getSortValues: (item) => ({
      name: item.name,
      provider: modelProviderLabel(t, item.provider),
      model: item.model,
      status: item.verificationStatus,
    }),
    isLoading,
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

  const getUsers = (model: ModelProjection) =>
    agentModelUses
      .filter((agent) => agent.modelIds.includes(model.id))
      .sort((a, b) => a.name.localeCompare(b.name));

  /** Why Set as default is disabled; usage does not matter here. */
  const getSetDefaultBlocker = (model: ModelProjection) => {
    if (isDefault(model)) return t("agentic.model.setDefaultAlready");
    if (model.verificationStatus !== "verified") {
      return t("agentic.model.setDefaultUnverified");
    }
    return undefined;
  };

  /** Why Delete is disabled: the default first, then unknown or actual usage. */
  const getDeleteBlocker = (model: ModelProjection, users: AgentModelUse[]) => {
    if (isDefault(model)) return t("agentic.model.deleteDefault");
    if (!isAgentsLoaded) return t("agentic.common.usageUnchecked");
    if (users.length > 0) {
      return t("agentic.model.deleteInUse", { count: users.length });
    }
    return undefined;
  };

  const getActions = (
    model: ModelProjection,
    users: AgentModelUse[]
  ): IAction[] => [
    { title: t("actions.edit"), onClick: () => setModalState(model) },
    ...(hasDefault
      ? [
          {
            title: t("agentic.model.setDefault"),
            onClick: () => requestSetDefault(model),
            ...disabledActionProps(
              getSetDefaultBlocker(model),
              "left",
              `models-table-row-${model.id}-set-default`
            ),
          },
        ]
      : []),
    { isSeparator: true },
    {
      title: t("actions.delete"),
      onClick: () => requestDelete(model),
      ...deleteActionProps(
        getDeleteBlocker(model, users),
        `models-table-row-${model.id}-delete`
      ),
    },
  ];

  const createButton = (ref?: React.Ref<HTMLButtonElement>) => (
    <Button
      ref={ref}
      variant={ButtonVariant.primary}
      onClick={() => setModalState("create")}
    >
      {t("agentic.model.create")}
    </Button>
  );

  const emptyState =
    models.length > 0 ? (
      <NoDataEmptyState
        title={t("message.noResultsFoundTitle")}
        description={t("message.noResultsFoundBody")}
      />
    ) : !canCreateModels ? (
      <NoDataEmptyState
        title={t("agentic.model.emptyTitle")}
        description={t("agentic.model.emptyReadOnly")}
      />
    ) : hasNoProviders ? (
      <NoDataEmptyState
        title={t("agentic.model.emptyTitle")}
        description={t("agentic.model.emptyNoProviders")}
        actions={
          <Button variant="primary" component={providersLink}>
            {t("agentic.model.goToProviders")}
          </Button>
        }
      />
    ) : (
      <NoDataEmptyState
        title={t("agentic.model.emptyTitle")}
        description={t("agentic.model.emptyDescription")}
        actions={createButton()}
      />
    );

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={t("agentic.model.title")}
          description={
            <Content component="p">{t("agentic.model.description")}</Content>
          }
          breadcrumbs={[]}
        />
      </PageSection>
      <PageSection hasBodyWrapper={false}>
        <ConditionalRender
          when={isFetching && !(models || fetchError)}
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
                {canCreateModels && (
                  <ToolbarGroup variant="action-group">
                    <ToolbarItem>
                      {hasNoProviders ? (
                        <Tooltip
                          content={t("agentic.model.createProviderFirst")}
                        >
                          <Button
                            variant={ButtonVariant.primary}
                            isAriaDisabled
                          >
                            {t("agentic.model.create")}
                          </Button>
                        </Tooltip>
                      ) : (
                        createButton(createButtonRef)
                      )}
                    </ToolbarItem>
                  </ToolbarGroup>
                )}
                <ToolbarItem {...paginationToolbarItemProps}>
                  <SimplePagination
                    idPrefix="models-table"
                    isTop
                    paginationProps={paginationProps}
                  />
                </ToolbarItem>
              </ToolbarContent>
            </Toolbar>
            <Table {...tableProps} aria-label={t("agentic.model.tableLabel")}>
              <Thead>
                <Tr>
                  {/* The row actions header is the named one below, so the
                      helper adds no unnamed header of its own after it. */}
                  <TableHeaderContentWithControls
                    {...tableControls}
                    numColumnsAfterData={0}
                  >
                    <Th {...getThProps({ columnKey: "name" })} />
                    <Th
                      {...getThProps({ columnKey: "provider" })}
                      modifier="wrap"
                    />
                    <Th {...getThProps({ columnKey: "model" })} />
                    <Th {...getThProps({ columnKey: "status" })} width={30} />
                    <Th
                      {...getThProps({ columnKey: "usage" })}
                      modifier="fitContent"
                    />
                    {canManageModels && (
                      <Th screenReaderText={t("actions.rowActions")} />
                    )}
                  </TableHeaderContentWithControls>
                </Tr>
              </Thead>
              <ConditionalTableBody
                isLoading={isLoading || isEmptyStateWaiting}
                isError={!!fetchError}
                errorEmptyState={
                  <AgenticFetchError
                    error={fetchError}
                    onRetry={() => void refetch()}
                  />
                }
                isNoData={currentPageItems.length === 0}
                noDataEmptyState={emptyState}
                numRenderedColumns={numRenderedColumns}
              >
                {currentPageItems.map((model, rowIndex) => {
                  const users = getUsers(model);
                  return (
                    <Tbody key={model.id} isExpanded={isCellExpanded(model)}>
                      <Tr {...getTrProps({ item: model })}>
                        <TableRowContentWithControls
                          {...tableControls}
                          item={model}
                          rowIndex={rowIndex}
                        >
                          <Td
                            modifier="nowrap"
                            {...getTdProps({ columnKey: "name" })}
                          >
                            {isDefault(model) ? (
                              <Flex
                                spaceItems={{ default: "spaceItemsSm" }}
                                alignItems={{ default: "alignItemsCenter" }}
                                flexWrap={{ default: "nowrap" }}
                              >
                                <FlexItem>{model.name}</FlexItem>
                                <FlexItem>
                                  <DefaultModelLabel />
                                </FlexItem>
                              </Flex>
                            ) : (
                              model.name
                            )}
                          </Td>
                          <Td {...getTdProps({ columnKey: "provider" })}>
                            {modelProviderLabel(t, model.provider)}
                          </Td>
                          <Td
                            modifier="nowrap"
                            {...getTdProps({ columnKey: "model" })}
                          >
                            <span className={textStyles.fontFamilyMonospace}>
                              {model.model}
                            </span>
                          </Td>
                          <Td {...getTdProps({ columnKey: "status" })}>
                            <VerificationStatusText
                              status={model.verificationStatus}
                              supportingText={verificationStatusText(model, {
                                pending: t("agentic.model.pendingEffect"),
                                notVerified: t(
                                  "agentic.model.notVerifiedEffect"
                                ),
                                unreachable: t(
                                  "agentic.model.unreachableEffect"
                                ),
                              })}
                            />
                          </Td>
                          <Td
                            modifier="nowrap"
                            {...getTdProps({ columnKey: "usage" })}
                          >
                            <UsedByPopover
                              users={users}
                              isLoaded={isAgentsLoaded}
                              isError={agentsError != null}
                              notUsed={t("agentic.model.notUsed")}
                              title={t("agentic.model.usedByTitle", {
                                count: users.length,
                              })}
                              toggleText={t("agentic.model.usedByAgents", {
                                count: users.length,
                              })}
                              renderUser={(agent) =>
                                // An Agent the Agents list leaves out has no page here.
                                agent.isListed ? (
                                  <Link
                                    {...to(
                                      generatePath(DevPaths.agentDetails, {
                                        agentId: agent.id,
                                      })
                                    )}
                                  >
                                    {agent.name}
                                  </Link>
                                ) : (
                                  agent.name
                                )
                              }
                            />
                          </Td>
                          {canManageModels && (
                            <Td isActionCell>
                              <ActionsColumn
                                items={getActions(model, users)}
                                {...rowActionsFocusProps}
                              />
                            </Td>
                          )}
                        </TableRowContentWithControls>
                      </Tr>
                    </Tbody>
                  );
                })}
              </ConditionalTableBody>
            </Table>
            <SimplePagination
              idPrefix="models-table"
              isTop={false}
              paginationProps={paginationProps}
            />
          </div>
        </ConditionalRender>
      </PageSection>

      <FormModal
        id="model-form-modal"
        isOpen={modalState != null}
        formKey={formKey}
        title={
          modelToEdit != null
            ? t("agentic.model.edit")
            : t("agentic.model.create")
        }
        description={
          modelToEdit != null
            ? t("agentic.model.editDescription")
            : t("agentic.model.createDescription")
        }
        onClose={() => setModalState(null)}
      >
        <ModelForm model={modelToEdit} onClose={() => setModalState(null)} />
      </FormModal>

      {deleteDialog}
      {setDefaultDialog}
    </>
  );
};

export default ModelsPage;
