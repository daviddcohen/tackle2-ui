import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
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

import { DevPaths } from "@app/Paths";
import { SkillCollection } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { FilterToolbar, FilterType } from "@app/components/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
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
import { rowActionsFocusProps } from "@app/pages/agentic/components/menu-return-focus";
import { NotReadyMarker } from "@app/pages/agentic/components/not-ready-marker";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteSkillCollectionMutation,
  useFetchAgentUses,
  useFetchSkillCollections,
} from "@app/queries/agentic";
import { agenticSkillCollectionsWriteScopes } from "@app/scopes";

import {
  collectionDeleteBlockedReason,
  collectionDeleteMessage,
} from "../skill-usage";

import { CollectionAgentsCell } from "./collection-agents-cell";
import { SkillCollectionModal } from "./skill-collection-form";

export const SkillCollectionsTab: React.FC = () => {
  const { t } = useTranslation();
  const canManageCollections = useHasSomeScopes(
    agenticSkillCollectionsWriteScopes
  );

  const { skillCollections, isLoading, fetchError, refetch } =
    useFetchSkillCollections();
  const { agentUses, isLoading: isLoadingAgentUses } = useFetchAgentUses();

  const [formModalState, setFormModalState, formKey] = useFormModalState<
    "create" | SkillCollection
  >();
  const createButtonRef = React.useRef<HTMLButtonElement>(null);
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<SkillCollection>(
    {
      useDeleteMutation: useDeleteSkillCollectionMutation,
      title: t("agentic.skillCollection.deleteTitle"),
      message: (collection) => collectionDeleteMessage(t, collection),
      deletedMessage: t("agentic.skillCollection.deleted"),
      focusAfterDelete: createButtonRef,
    }
  );

  const collectionPath = (collection: SkillCollection) =>
    generatePath(DevPaths.skillCollectionDetails, {
      collectionId: String(collection.id),
    });

  const hasDescriptions = capabilities.entityDescriptions;
  const tableControls = useLocalTableControls({
    persistTo: "urlParams",
    persistenceKeyPrefix: "skill-collections",
    tableName: "skill-collections-table",
    idProperty: "id",
    dataNameProperty: "name",
    items: skillCollections,
    columnNames: {
      name: t("terms.name"),
      description: t("terms.description"),
      skills: t("agentic.skillCollection.members"),
      agents: t("agentic.skillCollection.agents"),
    },
    isFilterEnabled: true,
    isSortEnabled: true,
    isPaginationEnabled: true,
    hasActionsColumn: canManageCollections,
    filterCategories: [
      {
        categoryKey: "name",
        title: t("terms.name"),
        type: FilterType.search,
        placeholderText: t("agentic.skillCollection.filterByName"),
        getItemValue: (item) => item?.name || "",
      },
    ],
    initialItemsPerPage: 10,
    sortableColumns: ["name"],
    initialSort: { columnKey: "name", direction: "asc" },
    getSortValues: (item) => ({ name: item?.name || "" }),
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

  const managedTooltip = t("agentic.common.managedByKonveyor");

  const skillsCell = (collection: SkillCollection) => {
    const [onlySkill] = collection.skills;
    const entries = collection.sourceEntries ?? [];
    const count = collection.skills.length + entries.length;
    if (count === 0) {
      return (
        <EmptyTextMessage
          message={
            collection.isEnumerating
              ? t("agentic.skillCollection.enumeratingTitle")
              : t("terms.none")
          }
        />
      );
    }
    // An entry that names a repository or image has no page.
    if (count === 1 && onlySkill == null) {
      return entries[0].name;
    }
    if (count === 1) {
      return (
        <Link
          to={generatePath(DevPaths.skillDetails, {
            skillId: String(onlySkill.id),
          })}
        >
          {onlySkill.name}
        </Link>
      );
    }
    return t("agentic.skillCollection.skillCount", { count });
  };

  const isStale = fetchError != null && skillCollections.length > 0;

  return (
    <PageSection hasBodyWrapper={false}>
      {/* The list wrapper, as on the archetypes page:
          inside the PageSection, so the toolbar, table and
          pagination do not get the section's row gap. */}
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
            {/* Filters stay expanded down to 1024 wide. */}
            <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
            {canManageCollections && (
              <ToolbarGroup variant="action-group">
                <ToolbarItem>
                  <Button
                    ref={createButtonRef}
                    type="button"
                    id="create-skill-collection"
                    variant={ButtonVariant.primary}
                    onClick={() => setFormModalState("create")}
                  >
                    {t("agentic.skillCollection.create")}
                  </Button>
                </ToolbarItem>
              </ToolbarGroup>
            )}
            <ToolbarItem {...paginationToolbarItemProps}>
              <SimplePagination
                idPrefix="skill-collections-table"
                isTop
                paginationProps={paginationProps}
              />
            </ToolbarItem>
          </ToolbarContent>
        </Toolbar>
        <Table {...tableProps} aria-label={t("agentic.skillCollection.title")}>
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
                <Th
                  {...getThProps({ columnKey: "skills" })}
                  modifier="fitContent"
                />
                <Th
                  {...getThProps({ columnKey: "agents" })}
                  modifier="fitContent"
                />
                {canManageCollections && (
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
              skillCollections.length > 0 ? (
                <NoDataEmptyState
                  title={t("message.noResultsFoundTitle")}
                  description={t("message.noResultsFoundBody")}
                />
              ) : (
                <NoDataEmptyState
                  title={t("agentic.skillCollection.emptyTitle")}
                  description={
                    canManageCollections
                      ? t("agentic.skillCollection.emptyDescription")
                      : undefined
                  }
                  actions={
                    canManageCollections && (
                      <Button
                        variant={ButtonVariant.primary}
                        onClick={() => setFormModalState("create")}
                      >
                        {t("agentic.skillCollection.create")}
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
            <Tbody>
              {currentPageItems.map((collection, rowIndex) => {
                const deleteBlockedReason = collectionDeleteBlockedReason(
                  t,
                  collection,
                  agentUses,
                  skillCollections
                );
                return (
                  <Tr key={collection.id} {...getTrProps({ item: collection })}>
                    <TableRowContentWithControls
                      {...tableControls}
                      item={collection}
                      rowIndex={rowIndex}
                    >
                      <Td {...getTdProps({ columnKey: "name" })}>
                        <Link to={collectionPath(collection)}>
                          {collection.name}
                        </Link>
                        <NotReadyMarker readiness={collection.readiness} />
                      </Td>
                      {hasDescriptions && (
                        <Td
                          {...getTdProps({ columnKey: "description" })}
                          modifier="truncate"
                          tooltip={collection.description || undefined}
                        >
                          {collection.description}
                        </Td>
                      )}
                      <Td
                        {...getTdProps({ columnKey: "skills" })}
                        modifier="nowrap"
                      >
                        {skillsCell(collection)}
                      </Td>
                      <Td
                        {...getTdProps({ columnKey: "agents" })}
                        modifier="nowrap"
                      >
                        <CollectionAgentsCell
                          collectionId={collection.id}
                          agentUses={agentUses}
                          isLoading={isLoadingAgentUses}
                        />
                      </Td>
                      {canManageCollections && (
                        <Td isActionCell>
                          <ActionsColumn
                            items={[
                              {
                                title: t("actions.edit"),
                                onClick: () => setFormModalState(collection),
                                ...disabledActionProps(
                                  collection.operatorManaged
                                    ? managedTooltip
                                    : undefined,
                                  undefined,
                                  `skill-collections-table-row-${collection.id}-edit`
                                ),
                              },
                              { isSeparator: true },
                              {
                                title: t("actions.delete"),
                                onClick: () => requestDelete(collection),
                                ...deleteActionProps(
                                  collection.operatorManaged
                                    ? managedTooltip
                                    : deleteBlockedReason,
                                  `skill-collections-table-row-${collection.id}-delete`
                                ),
                              },
                            ]}
                            {...rowActionsFocusProps}
                            actionsToggle={rowActionsToggle(
                              t("actions.rowActionsFor", {
                                name: collection.name,
                              })
                            )}
                          />
                        </Td>
                      )}
                    </TableRowContentWithControls>
                  </Tr>
                );
              })}
            </Tbody>
          </ConditionalTableBody>
        </Table>
        <SimplePagination
          idPrefix="skill-collections-table"
          isTop={false}
          paginationProps={paginationProps}
        />
      </div>

      <SkillCollectionModal
        isOpen={formModalState !== null}
        formKey={formKey}
        collection={formModalState !== "create" ? formModalState : null}
        onClose={() => setFormModalState(null)}
      />

      {deleteDialog}
    </PageSection>
  );
};
