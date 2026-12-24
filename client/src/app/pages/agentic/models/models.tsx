import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import {
  Button,
  ButtonVariant,
  Flex,
  FlexItem,
  PageSection,
  Toolbar,
  ToolbarContent,
  ToolbarGroup,
  ToolbarItem,
  Tooltip,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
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
import { AgentUse, ModelProjection } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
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
import {
  AgenticFetchAlert,
  AgenticFetchError,
} from "@app/components/agentic-fetch-error";
import { rowActionsToggle } from "@app/components/row-actions-toggle";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { useFormModalState } from "@app/hooks/useFormModalState";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import { VerificationStatusText } from "@app/pages/agentic/components/agentic-status";
import { FormModal } from "@app/pages/agentic/components/form-modal";
import { rowActionsFocusProps } from "@app/pages/agentic/components/menu-return-focus";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteModelMutation,
  useFetchAgentUses,
  useFetchModels,
  useFetchProviders,
} from "@app/queries/agentic";
import { agenticGatewaysWriteScopes } from "@app/scopes";
import { universalComparator } from "@app/utils/utils";

import { DefaultModelLabel } from "./components/default-model-label";
import { ModelForm } from "./components/model-form";
import { verificationStatusText } from "./components/status-text";
import { useSetDefaultModel } from "./components/use-set-default-model";
import { UsedByPopover } from "./components/used-by-popover";

const ModelsPage: React.FC = () => {
  const { t } = useTranslation();
  const canManageModels = useHasSomeScopes(agenticGatewaysWriteScopes);
  // A new model takes its endpoint and credential from a Provider resource.
  const canCreateModels = canManageModels && capabilities.providers;
  const hasDefault = capabilities.defaultModel;
  const { models, isLoading, fetchError, refetch } = useFetchModels();
  // Every agent on the Hub, also those the Agents list leaves out.
  const { agentUses, fetchError: agentsError } = useFetchAgentUses();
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
  // The empty page offers its next step once the providers are known.
  const isEmptyStateWaiting =
    canCreateModels && models.length === 0 && isLoadingProviders;
  const providersLink = useLinkComponent(AdminPaths.providers);
  const [modalState, setModalState, formKey] = useFormModalState<
    "create" | ModelProjection
  >();
  const modelToEdit = modalState === "create" ? null : modalState;
  // Whether the changes in the open form start a new check. `formKey` tells an
  // earlier opening apart.
  const [recheck, setRecheck] = React.useState<{
    formKey: React.Key;
    isRecheck: boolean;
  }>();
  const isRecheckEdit = recheck?.formKey === formKey && recheck.isRecheck;
  const onRecheckChange = React.useCallback(
    (isRecheck: boolean) => setRecheck({ formKey, isRecheck }),
    [formKey]
  );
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
      provider: t("terms.provider"),
      model: t("agentic.model.modelId"),
      status: t("agentic.model.status"),
      usage: t("agentic.model.usage"),
    },
    isFilterEnabled: true,
    isSortEnabled: true,
    isPaginationEnabled: true,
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
    sortableColumns: ["name", "provider", "model", "status"],
    initialSort: { columnKey: "name", direction: "asc" },
    getSortValues: (item) => ({
      name: item.name,
      provider: item.provider.name,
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
    (agentUses ?? [])
      .filter((agent) => agent.modelIds.includes(model.id))
      .sort((a, b) => universalComparator(a.name, b.name));

  const getSetDefaultBlocker = (model: ModelProjection) => {
    if (isDefault(model)) return t("agentic.model.setDefaultAlready");
    if (model.verificationStatus !== "verified") {
      return t("agentic.model.setDefaultUnverified");
    }
    return undefined;
  };

  const getDeleteBlocker = (model: ModelProjection, users: AgentUse[]) => {
    if (isDefault(model)) return t("agentic.model.deleteDefault");
    if (agentUses == null) return t("agentic.common.usageUnchecked");
    if (users.length > 0) {
      return t("agentic.model.deleteInUse");
    }
    return undefined;
  };

  const getActions = (model: ModelProjection, users: AgentUse[]): IAction[] => [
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

  const emptyState =
    models.length > 0 ? (
      <NoDataEmptyState
        title={t("message.noResultsFoundTitle")}
        description={t("message.noResultsFoundBody")}
      />
    ) : !canCreateModels ? (
      <NoDataEmptyState
        title={t("agentic.model.emptyTitle")}
        description={
          canManageModels ? t("agentic.model.emptyCreatedOnHub") : undefined
        }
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
        actions={
          <Button
            variant={ButtonVariant.primary}
            onClick={() => setModalState("create")}
          >
            {t("agentic.model.create")}
          </Button>
        }
      />
    );

  const isStale = fetchError != null && models.length > 0;

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader title={t("agentic.model.title")} breadcrumbs={[]} />
      </PageSection>
      <PageSection hasBodyWrapper={false}>
        <div
          style={{
            backgroundColor:
              "var(--pf-t--global--background--color--primary--default)",
          }}
        >
          {isStale && (
            <AgenticFetchAlert
              className={spacing.mbMd}
              title={t("agentic.fetchError.staleTitle")}
              error={fetchError}
              onRetry={() => void refetch()}
            />
          )}
          <Toolbar
            {...toolbarProps}
            numberOfFiltersText={(count) =>
              t("agentic.common.filtersApplied", { count })
            }
          >
            <ToolbarContent>
              <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
              {canCreateModels && (
                <ToolbarGroup variant="action-group">
                  <ToolbarItem>
                    {hasNoProviders ? (
                      <Tooltip content={t("agentic.model.createProviderFirst")}>
                        <Button variant={ButtonVariant.primary} isAriaDisabled>
                          {t("agentic.model.create")}
                        </Button>
                      </Tooltip>
                    ) : (
                      <Button
                        ref={createButtonRef}
                        variant={ButtonVariant.primary}
                        onClick={() => setModalState("create")}
                      >
                        {t("agentic.model.create")}
                      </Button>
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
                {/* The actions column has its own header below. */}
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
              isError={fetchError != null && !isStale}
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
                        <Td {...getTdProps({ columnKey: "name" })}>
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
                          {model.provider.name}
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
                            reason={verificationStatusText(model, {
                              pending: t("agentic.model.pendingEffect"),
                              notVerified: t("agentic.model.notVerifiedEffect"),
                              // Without a Provider resource the connection
                              // is set on the Hub.
                              unreachable: model.isRuntimeProvider
                                ? t("agentic.model.unreachableEffectHub")
                                : t("agentic.model.unreachableEffect"),
                            })}
                          />
                        </Td>
                        <Td
                          modifier="nowrap"
                          {...getTdProps({ columnKey: "usage" })}
                        >
                          <UsedByPopover
                            users={users}
                            isLoaded={agentUses != null}
                            isError={agentsError != null}
                            title={t("agentic.model.usedByTitle", {
                              count: users.length,
                            })}
                            toggleText={t("agentic.model.usedByAgents", {
                              count: users.length,
                            })}
                            renderUser={(agent) =>
                              // An agent the list leaves out has no page.
                              agent.isListed ? (
                                <Link
                                  to={generatePath(DevPaths.agentDetails, {
                                    agentId: agent.id,
                                  })}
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
                              actionsToggle={rowActionsToggle(
                                t("actions.rowActionsFor", { name: model.name })
                              )}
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
        // The Hub does not check a model that is Not verified. Without
        // `entityDescriptions` an edit can only change what the Hub checks, so
        // the text shows at once.
        description={
          modelToEdit != null &&
          modelToEdit.verificationStatus !== "notVerified" &&
          (!capabilities.entityDescriptions || isRecheckEdit)
            ? t("agentic.model.editDescription")
            : undefined
        }
        onClose={() => setModalState(null)}
      >
        <ModelForm
          model={modelToEdit}
          onClose={() => setModalState(null)}
          onRecheckChange={onRecheckChange}
        />
      </FormModal>

      {deleteDialog}
      {setDefaultDialog}
    </>
  );
};

export default ModelsPage;
