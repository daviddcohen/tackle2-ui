import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  ButtonVariant,
  PageSection,
  Toolbar,
  ToolbarContent,
  ToolbarGroup,
  ToolbarItem,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import {
  ActionsColumn,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from "@patternfly/react-table";

import { ModelProjection, Provider } from "@app/agentic";
import { providerTypeLabel } from "@app/agentic/adapters";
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
import { deleteActionProps } from "@app/components/action-props";
import {
  AgenticFetchAlert,
  AgenticFetchError,
} from "@app/components/agentic-fetch-error";
import { rowActionsToggle } from "@app/components/row-actions-toggle";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { useFormModalState } from "@app/hooks/useFormModalState";
import {
  VerificationStatusText,
  statusPresentation,
} from "@app/pages/agentic/components/agentic-status";
import { FormModal } from "@app/pages/agentic/components/form-modal";
import { rowActionsFocusProps } from "@app/pages/agentic/components/menu-return-focus";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import { verificationStatusText } from "@app/pages/agentic/models/components/status-text";
import { UsedByPopover } from "@app/pages/agentic/models/components/used-by-popover";
import {
  useDeleteProviderMutation,
  useFetchModels,
  useFetchProviders,
} from "@app/queries/agentic";
import { agenticGatewaysWriteScopes } from "@app/scopes";

import { ProviderForm } from "./components/provider-form";

const ProvidersPage: React.FC = () => {
  const { t } = useTranslation();
  const canManageProviders = useHasSomeScopes(agenticGatewaysWriteScopes);

  const { providers, isLoading, fetchError, refetch } = useFetchProviders();
  const {
    models,
    isSuccess: isModelsLoaded,
    fetchError: modelsError,
  } = useFetchModels();
  const getModels = (provider: Provider) =>
    models
      .filter(
        (model) => !model.isRuntimeProvider && model.provider.id === provider.id
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  const [createUpdateModalState, setCreateUpdateModalState, formKey] =
    useFormModalState<"create" | Provider>();
  const isModalOpen = createUpdateModalState !== null;
  const providerToEdit =
    createUpdateModalState !== "create" ? createUpdateModalState : null;

  const createButtonRef = React.useRef<HTMLButtonElement>(null);
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<Provider>({
    useDeleteMutation: useDeleteProviderMutation,
    title: t("agentic.provider.deleteTitle"),
    message: (provider) =>
      t("agentic.provider.deleteBody", { provider: provider.name }),
    deletedMessage: t("agentic.provider.deleted"),
    focusAfterDelete: createButtonRef,
  });

  const tableControls = useLocalTableControls({
    persistTo: "urlParams",
    persistenceKeyPrefix: "providers",
    tableName: "providers-table",
    idProperty: "id",
    dataNameProperty: "name",
    items: providers,
    columnNames: {
      name: t("terms.name"),
      providerType: t("agentic.provider.type"),
      endpoint: t("agentic.provider.endpointColumn"),
      status: t("agentic.provider.status"),
      usedBy: t("agentic.provider.usedBy"),
    },
    isFilterEnabled: true,
    isSortEnabled: true,
    isPaginationEnabled: true,
    hasActionsColumn: canManageProviders,
    filterCategories: [
      {
        categoryKey: "name",
        title: t("terms.name"),
        type: FilterType.search,
        placeholderText: t("agentic.provider.filterByName"),
        getItemValue: (item) => item.name,
      },
      {
        categoryKey: "status",
        title: t("agentic.provider.status"),
        type: FilterType.multiselect,
        placeholderText: t("agentic.provider.filterByStatus"),
        selectOptions: Object.entries(statusPresentation.verification).map(
          ([status, { labelKey }]) => ({ value: status, label: t(labelKey) })
        ),
        matcher: (filter: string, item: Provider) =>
          item.verificationStatus === filter,
      },
    ],
    initialItemsPerPage: 10,
    sortableColumns: ["name", "providerType", "status"],
    initialSort: { columnKey: "name", direction: "asc" },
    getSortValues: (item) => ({
      name: item.name,
      providerType: providerTypeLabel(t, item.providerType),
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
  } = tableControls;

  const getDeleteBlocker = (users: ModelProjection[]) => {
    if (!isModelsLoaded) return t("agentic.common.usageUnchecked");
    if (users.length > 0) {
      return t("agentic.provider.deleteInUse");
    }
    return undefined;
  };

  const closeModal = () => setCreateUpdateModalState(null);

  const isStale = fetchError != null && providers.length > 0;

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader title={t("agentic.provider.title")} breadcrumbs={[]} />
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
              {canManageProviders && (
                <ToolbarGroup variant="action-group">
                  <ToolbarItem>
                    <Button
                      type="button"
                      id="create-provider"
                      ref={createButtonRef}
                      variant={ButtonVariant.primary}
                      onClick={() => setCreateUpdateModalState("create")}
                    >
                      {t("agentic.provider.create")}
                    </Button>
                  </ToolbarItem>
                </ToolbarGroup>
              )}
              <ToolbarItem {...paginationToolbarItemProps}>
                <SimplePagination
                  idPrefix="providers-table"
                  isTop
                  paginationProps={paginationProps}
                />
              </ToolbarItem>
            </ToolbarContent>
          </Toolbar>
          <Table {...tableProps} aria-label={t("agentic.provider.tableLabel")}>
            <Thead>
              <Tr>
                {/* The actions column has its own header below. */}
                <TableHeaderContentWithControls
                  {...tableControls}
                  numColumnsAfterData={0}
                >
                  <Th {...getThProps({ columnKey: "name" })} />
                  <Th {...getThProps({ columnKey: "providerType" })} />
                  <Th {...getThProps({ columnKey: "endpoint" })} width={25} />
                  <Th {...getThProps({ columnKey: "status" })} width={30} />
                  <Th
                    {...getThProps({ columnKey: "usedBy" })}
                    modifier="fitContent"
                  />
                  {canManageProviders && (
                    <Th screenReaderText={t("actions.rowActions")} />
                  )}
                </TableHeaderContentWithControls>
              </Tr>
            </Thead>
            <ConditionalTableBody
              isLoading={isLoading}
              isError={fetchError != null && !isStale}
              errorEmptyState={
                <AgenticFetchError
                  error={fetchError}
                  onRetry={() => void refetch()}
                />
              }
              isNoData={currentPageItems.length === 0}
              noDataEmptyState={
                providers.length > 0 ? (
                  <NoDataEmptyState
                    title={t("message.noResultsFoundTitle")}
                    description={t("message.noResultsFoundBody")}
                  />
                ) : (
                  <NoDataEmptyState
                    title={t("agentic.provider.emptyTitle")}
                    description={
                      canManageProviders
                        ? t("agentic.provider.emptyDescription")
                        : undefined
                    }
                    actions={
                      canManageProviders ? (
                        <Button
                          type="button"
                          variant={ButtonVariant.primary}
                          onClick={() => setCreateUpdateModalState("create")}
                        >
                          {t("agentic.provider.create")}
                        </Button>
                      ) : undefined
                    }
                  />
                )
              }
              numRenderedColumns={numRenderedColumns}
            >
              {currentPageItems.map((provider, rowIndex) => {
                const users = getModels(provider);
                const deleteBlocker = getDeleteBlocker(users);
                return (
                  <Tbody key={provider.id}>
                    <Tr {...getTrProps({ item: provider })}>
                      <TableRowContentWithControls
                        {...tableControls}
                        item={provider}
                        rowIndex={rowIndex}
                      >
                        <Td {...getTdProps({ columnKey: "name" })}>
                          {provider.name}
                        </Td>
                        <Td
                          modifier="nowrap"
                          {...getTdProps({ columnKey: "providerType" })}
                        >
                          {providerTypeLabel(t, provider.providerType)}
                        </Td>
                        <Td
                          modifier="truncate"
                          tooltip={provider.endpoint}
                          {...getTdProps({ columnKey: "endpoint" })}
                        >
                          {provider.endpoint}
                        </Td>
                        <Td {...getTdProps({ columnKey: "status" })}>
                          <VerificationStatusText
                            status={provider.verificationStatus}
                            reason={verificationStatusText(provider, {
                              notVerified: t(
                                "agentic.provider.notVerifiedEffect"
                              ),
                              unreachable: t(
                                "agentic.provider.unreachableEffect"
                              ),
                            })}
                          />
                        </Td>
                        <Td
                          modifier="nowrap"
                          {...getTdProps({ columnKey: "usedBy" })}
                        >
                          <UsedByPopover
                            users={users}
                            isLoaded={isModelsLoaded}
                            isError={modelsError != null}
                            title={t("agentic.provider.usedByTitle", {
                              count: users.length,
                            })}
                            toggleText={t("agentic.provider.usedByModels", {
                              count: users.length,
                            })}
                          />
                        </Td>
                        {canManageProviders && (
                          <Td isActionCell>
                            <ActionsColumn
                              items={[
                                {
                                  title: t("actions.edit"),
                                  onClick: () =>
                                    setCreateUpdateModalState(provider),
                                },
                                { isSeparator: true },
                                {
                                  title: t("actions.delete"),
                                  onClick: () => requestDelete(provider),
                                  ...deleteActionProps(
                                    deleteBlocker,
                                    `providers-table-row-${provider.id}-delete`
                                  ),
                                },
                              ]}
                              {...rowActionsFocusProps}
                              actionsToggle={rowActionsToggle(
                                t("actions.rowActionsFor", {
                                  name: provider.name,
                                })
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
            idPrefix="providers-table"
            isTop={false}
            paginationProps={paginationProps}
          />
        </div>
      </PageSection>

      <FormModal
        id="create-edit-provider-modal"
        isOpen={isModalOpen}
        formKey={formKey}
        title={
          providerToEdit != null
            ? t("agentic.provider.edit")
            : t("agentic.provider.create")
        }
        // Saving starts no check for a provider that cannot be verified.
        description={
          providerToEdit != null &&
          providerToEdit.verificationStatus !== "notVerified"
            ? t("agentic.provider.editDescription")
            : undefined
        }
        onClose={closeModal}
      >
        <ProviderForm provider={providerToEdit} onClose={closeModal} />
      </FormModal>

      {deleteDialog}
    </>
  );
};

export default ProvidersPage;
