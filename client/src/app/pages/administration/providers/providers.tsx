import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  ButtonVariant,
  Content,
  PageSection,
  Toolbar,
  ToolbarContent,
  ToolbarGroup,
  ToolbarItem,
} from "@patternfly/react-core";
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
import { deleteActionProps } from "@app/components/action-props";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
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

  const { providers, isFetching, isLoading, fetchError, refetch } =
    useFetchProviders();
  // Usage comes from the models query: never "Not used" or an enabled Delete before it succeeded.
  const {
    models,
    isSuccess: isModelsLoaded,
    fetchError: modelsError,
  } = useFetchModels();
  const getModels = (provider: Provider) =>
    models
      .filter((model) => model.provider.id === provider.id)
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
    // No actions column at all for a user who has no actions.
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
      providerType: t(`agentic.provider.types.${item.providerType}`),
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
      return t("agentic.provider.deleteInUse", { count: users.length });
    }
    return undefined;
  };

  const closeModal = () => setCreateUpdateModalState(null);
  // The toolbar and the empty state each render their own button: an element id must stay unique.
  const renderCreateButton = (
    id?: string,
    ref?: React.Ref<HTMLButtonElement>
  ) => (
    <Button
      type="button"
      id={id}
      ref={ref}
      variant={ButtonVariant.primary}
      onClick={() => setCreateUpdateModalState("create")}
    >
      {t("agentic.provider.create")}
    </Button>
  );

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={t("agentic.provider.title")}
          description={
            <Content component="p">{t("agentic.provider.description")}</Content>
          }
          breadcrumbs={[]}
        />
      </PageSection>

      <PageSection hasBodyWrapper={false}>
        <ConditionalRender
          when={isFetching && !(providers || fetchError)}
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
                {canManageProviders && (
                  <ToolbarGroup variant="action-group">
                    <ToolbarItem>
                      {renderCreateButton("create-provider", createButtonRef)}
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
            <Table
              {...tableProps}
              aria-label={t("agentic.provider.tableLabel")}
            >
              <Thead>
                <Tr>
                  {/* The row actions header is the named one below, so the
                      helper adds no unnamed header of its own after it. */}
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
                isError={!!fetchError}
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
                          : t("agentic.provider.emptyReadOnly")
                      }
                      actions={
                        canManageProviders ? renderCreateButton() : undefined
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
                          <Td
                            modifier="nowrap"
                            {...getTdProps({ columnKey: "name" })}
                          >
                            {provider.name}
                          </Td>
                          <Td
                            modifier="nowrap"
                            {...getTdProps({ columnKey: "providerType" })}
                          >
                            {t(
                              `agentic.provider.types.${provider.providerType}`,
                              { defaultValue: provider.providerType }
                            )}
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
                              // A provider's status does not block its
                              // models: only the reason and what to check.
                              supportingText={verificationStatusText(provider, {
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
                            {/* One model is its name (models have no page). */}
                            <UsedByPopover
                              users={users}
                              isLoaded={isModelsLoaded}
                              isError={modelsError != null}
                              notUsed={t("agentic.provider.notUsed")}
                              title={t("agentic.provider.usedByTitle", {
                                count: users.length,
                              })}
                              toggleText={t("agentic.provider.usedByModels", {
                                count: users.length,
                              })}
                              showSingleUser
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
        </ConditionalRender>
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
        description={
          providerToEdit == null
            ? t("agentic.provider.createDescription")
            : providerToEdit.verificationStatus === "verified"
              ? t("agentic.provider.editVerifiedDescription")
              : // the status alert already says to save to verify it again
                t("agentic.provider.editDescription")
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
