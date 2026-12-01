import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import {
  Button,
  ButtonVariant,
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

import { DevPaths } from "@app/Paths";
import { SkillCollection } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { ConditionalRender } from "@app/components/ConditionalRender";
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
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
import { useFormModalState } from "@app/hooks/useFormModalState";
import { rowActionsFocusProps } from "@app/pages/agentic/components/menu-return-focus";
import { NotReadyMarker } from "@app/pages/agentic/components/not-ready-marker";
import { useDeleteWithConfirm } from "@app/pages/agentic/components/use-delete-with-confirm";
import {
  useDeleteSkillCollectionMutation,
  useFetchAgentSkillUses,
  useFetchAgents,
  useFetchSkillCollections,
} from "@app/queries/agentic";
import { agenticSkillCollectionsWriteScopes } from "@app/scopes";

import { CountLink } from "../../components/count-link";
import {
  useCollectionDeleteBlockedReason,
  useCollectionEditBlockedReason,
} from "../skill-usage";

import { CollectionAgentsCell } from "./collection-agents-cell";
import { SkillCollectionModal } from "./skill-collection-form";

/** The Skill collections tab of the Skills page. */
export const SkillCollectionsTab: React.FC = () => {
  const { t } = useTranslation();
  const { to } = useBreadcrumbs(t("sidebar.skills"), []);
  const canManageCollections = useHasSomeScopes(
    agenticSkillCollectionsWriteScopes
  );
  const collectionDeleteBlockedReason = useCollectionDeleteBlockedReason();
  const collectionEditBlockedReason = useCollectionEditBlockedReason();

  const { skillCollections, isFetching, fetchError, refetch } =
    useFetchSkillCollections();
  const {
    agents,
    isLoading: isLoadingAgents,
    fetchError: agentsError,
  } = useFetchAgents();
  // The Agents cell waits for the agents query.
  const knownAgents =
    isLoadingAgents || agentsError != null ? undefined : agents;
  // The delete blocker reads every Agent, those the Agents list leaves out too.
  const { agentSkillUses } = useFetchAgentSkillUses();

  const [formModalState, setFormModalState, formKey] = useFormModalState<
    "create" | SkillCollection
  >();
  const createButtonRef = React.useRef<HTMLButtonElement>(null);
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<SkillCollection>(
    {
      useDeleteMutation: useDeleteSkillCollectionMutation,
      title: t("agentic.skillCollection.deleteTitle"),
      message: (collection) =>
        t("agentic.skillCollection.deleteDescription", {
          name: collection.name,
        }),
      deletedMessage: t("agentic.skillCollection.deleted"),
      focusAfterDelete: createButtonRef,
    }
  );

  const collectionPath = (collection: SkillCollection) =>
    generatePath(DevPaths.skillCollectionDetails, {
      collectionId: String(collection.id),
    });

  // No Description column where the server stores no descriptions.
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
  } = tableControls;

  // The toolbar's button takes focus after a delete.
  const renderCreateButton = (ref?: React.Ref<HTMLButtonElement>) => (
    <Button
      ref={ref}
      type="button"
      id="create-skill-collection"
      variant={ButtonVariant.primary}
      onClick={() => setFormModalState("create")}
    >
      {t("agentic.skillCollection.create")}
    </Button>
  );

  const managedTooltip = t("agentic.common.managedByKonveyor");

  const skillsCell = (collection: SkillCollection) => {
    const [onlySkill] = collection.skills;
    const entries = collection.sourceEntries ?? [];
    const count = collection.skills.length + entries.length;
    if (count === 0) {
      return <EmptyTextMessage message={t("terms.none")} />;
    }
    // One object in a cell is its name; an entry with no skill has no page.
    if (count === 1 && onlySkill == null) {
      return entries[0].name;
    }
    if (count === 1) {
      return (
        <Link
          {...to(
            generatePath(DevPaths.skillDetails, {
              skillId: String(onlySkill.id),
            })
          )}
        >
          {onlySkill.name}
        </Link>
      );
    }
    return (
      <CountLink to={to(collectionPath(collection))}>
        {t("agentic.skillCollection.skillCount", { count })}
      </CountLink>
    );
  };

  return (
    <PageSection hasBodyWrapper={false}>
      <ConditionalRender
        when={isFetching && !(skillCollections || fetchError)}
        then={<AppPlaceholder />}
      >
        {/* The list wrapper of archetypes-page.tsx, kept for parity:
            inside the PageSection, so the toolbar, table and
            pagination do not get the section's row gap. */}
        <div
          style={{
            backgroundColor:
              "var(--pf-t--global--background--color--primary--default)",
          }}
        >
          <Toolbar {...toolbarProps}>
            <ToolbarContent>
              {/* Filters stay expanded down to 1024 wide. */}
              <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
              {canManageCollections && (
                <ToolbarGroup variant="action-group">
                  <ToolbarItem>
                    {renderCreateButton(createButtonRef)}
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
          <Table
            {...tableProps}
            aria-label={t("agentic.skillCollection.title")}
          >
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
                        : t("agentic.skillCollection.emptyDescriptionReadOnly")
                    }
                    actions={canManageCollections && renderCreateButton()}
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
                    collection,
                    agentSkillUses,
                    skillCollections
                  );
                  return (
                    <Tr
                      key={collection.id}
                      {...getTrProps({ item: collection })}
                    >
                      <TableRowContentWithControls
                        {...tableControls}
                        item={collection}
                        rowIndex={rowIndex}
                      >
                        <Td {...getTdProps({ columnKey: "name" })}>
                          <Link {...to(collectionPath(collection))}>
                            {collection.name}
                          </Link>
                          <NotReadyMarker
                            title={t("agentic.skillCollection.notReadyTitle")}
                            readiness={collection.readiness}
                          />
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
                            agents={knownAgents}
                            isLoading={isLoadingAgents}
                            linkTo={to}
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
                                    collectionEditBlockedReason(collection),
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
      </ConditionalRender>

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
