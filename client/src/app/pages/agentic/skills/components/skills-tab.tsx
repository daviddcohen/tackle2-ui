import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import {
  Button,
  ButtonVariant,
  DropdownItem,
  Flex,
  FlexItem,
  Label,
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
import { Skill, SkillSourceType } from "@app/agentic";
import { useHasSomeScopes } from "@app/auth";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { ConditionalRender } from "@app/components/ConditionalRender";
import { FilterToolbar, FilterType } from "@app/components/FilterToolbar";
import { KebabDropdown } from "@app/components/KebabDropdown";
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
  useDeleteSkillMutation,
  useFetchAgentSkillUses,
  useFetchSkillCollections,
  useFetchSkills,
} from "@app/queries/agentic";
import { agenticSkillsWriteScopes } from "@app/scopes";

import {
  useSkillDeleteBlockedReason,
  useSkillReadOnlyReason,
} from "../skill-usage";
import { SkillUsageSummary } from "../skill-usage-summary";

import { ImportSkillModal } from "./import-skill-modal";
import { SkillModal } from "./skill-modal";

const SOURCE_TYPES: SkillSourceType[] = ["inline", "git", "oci"];

/** The Skills tab of the Skills page. */
export const SkillsTab: React.FC = () => {
  const { t } = useTranslation();
  const { to } = useBreadcrumbs(t("sidebar.skills"), []);
  const canManageSkills = useHasSomeScopes(agenticSkillsWriteScopes);
  const skillDeleteBlockedReason = useSkillDeleteBlockedReason();
  const skillReadOnlyReason = useSkillReadOnlyReason();

  const { skills, isFetching, fetchError, refetch } = useFetchSkills();
  const {
    skillCollections,
    isLoading: isLoadingCollections,
    fetchError: collectionsError,
  } = useFetchSkillCollections();
  // Memberships block a delete; unknown until the collections have loaded.
  const knownCollections =
    isLoadingCollections || collectionsError != null
      ? undefined
      : skillCollections;
  // Agents the Agents list leaves out block a delete too.
  const { agentSkillUses } = useFetchAgentSkillUses();

  const [formModalState, setFormModalState, formKey] = useFormModalState<
    "create" | Skill
  >();
  const skillToUpdate = formModalState !== "create" ? formModalState : null;
  const [isImportModalOpen, setIsImportModalOpen] = React.useState(false);
  const createButtonRef = React.useRef<HTMLButtonElement>(null);
  const { requestDelete, deleteDialog } = useDeleteWithConfirm<Skill>({
    useDeleteMutation: useDeleteSkillMutation,
    title: t("agentic.skill.deleteTitle"),
    message: (skill) =>
      t("agentic.skill.deleteDescription", { name: skill.name }),
    deletedMessage: t("agentic.skill.deleted"),
    focusAfterDelete: createButtonRef,
  });

  const sourceLabel = (sourceType: SkillSourceType) =>
    t(`agentic.skill.sourceTypes.${sourceType}`);

  const tableControls = useLocalTableControls({
    persistTo: "urlParams",
    persistenceKeyPrefix: "skills",
    tableName: "skills-table",
    idProperty: "id",
    dataNameProperty: "name",
    items: skills,
    columnNames: {
      name: t("terms.name"),
      description: t("terms.description"),
      source: t("terms.source"),
      usage: t("agentic.skill.usage"),
    },
    isFilterEnabled: true,
    isSortEnabled: true,
    isPaginationEnabled: true,
    hasActionsColumn: canManageSkills,
    filterCategories: [
      {
        categoryKey: "name",
        title: t("terms.name"),
        type: FilterType.search,
        placeholderText: t("agentic.skill.filterByName"),
        getItemValue: (item) => item?.name || "",
      },
      {
        categoryKey: "source",
        title: t("terms.source"),
        type: FilterType.multiselect,
        placeholderText: t("agentic.skill.filterBySourceType"),
        selectOptions: SOURCE_TYPES.map((value) => ({
          value,
          label: sourceLabel(value),
        })),
        matcher: (filter: string, item: Skill) => item.sourceType === filter,
      },
    ],
    initialItemsPerPage: 10,
    sortableColumns: ["name", "source"],
    initialSort: { columnKey: "name", direction: "asc" },
    getSortValues: (item) => ({
      name: item?.name || "",
      source: sourceLabel(item.sourceType),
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
  } = tableControls;

  // The toolbar's button takes focus after a delete.
  const renderCreateButton = (ref?: React.Ref<HTMLButtonElement>) => (
    <Button
      ref={ref}
      type="button"
      id="create-skill"
      variant={ButtonVariant.primary}
      onClick={() => setFormModalState("create")}
    >
      {t("agentic.skill.create")}
    </Button>
  );

  return (
    <PageSection hasBodyWrapper={false}>
      <ConditionalRender
        when={isFetching && !(skills || fetchError)}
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
              {canManageSkills && (
                <ToolbarGroup variant="action-group">
                  <ToolbarItem>
                    {renderCreateButton(createButtonRef)}
                  </ToolbarItem>
                  <ToolbarItem>
                    <KebabDropdown
                      ariaLabel={t("agentic.skill.toolbarActions")}
                      dropdownItems={[
                        <DropdownItem
                          key="import-skill"
                          id="import-skill"
                          onClick={() => setIsImportModalOpen(true)}
                        >
                          {t("agentic.skill.importFile")}
                        </DropdownItem>,
                      ]}
                    />
                  </ToolbarItem>
                </ToolbarGroup>
              )}
              <ToolbarItem {...paginationToolbarItemProps}>
                <SimplePagination
                  idPrefix="skills-table"
                  isTop
                  paginationProps={paginationProps}
                />
              </ToolbarItem>
            </ToolbarContent>
          </Toolbar>
          <Table {...tableProps} aria-label={t("agentic.skill.title")}>
            <Thead>
              <Tr>
                {/* The row actions header is the named one below, so the
                    helper adds no unnamed header of its own after it. */}
                <TableHeaderContentWithControls
                  {...tableControls}
                  numColumnsAfterData={0}
                >
                  <Th {...getThProps({ columnKey: "name" })} width={20} />
                  <Th
                    {...getThProps({ columnKey: "description" })}
                    width={30}
                  />
                  <Th
                    {...getThProps({ columnKey: "source" })}
                    modifier="fitContent"
                  />
                  {/* Not sortable: it counts several kinds of things. */}
                  <Th {...getThProps({ columnKey: "usage" })} />
                  {canManageSkills && (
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
                skills.length > 0 ? (
                  <NoDataEmptyState
                    title={t("message.noResultsFoundTitle")}
                    description={t("message.noResultsFoundBody")}
                  />
                ) : (
                  <NoDataEmptyState
                    title={t("agentic.skill.emptyTitle")}
                    description={
                      canManageSkills
                        ? t("agentic.skill.emptyDescription")
                        : t("agentic.skill.emptyDescriptionReadOnly")
                    }
                    actions={
                      canManageSkills && (
                        <>
                          {renderCreateButton()}
                          <Button
                            variant={ButtonVariant.link}
                            onClick={() => setIsImportModalOpen(true)}
                          >
                            {t("agentic.skill.importFile")}
                          </Button>
                        </>
                      )
                    }
                  />
                )
              }
              numRenderedColumns={numRenderedColumns}
            >
              <Tbody>
                {currentPageItems.map((skill, rowIndex) => {
                  const readOnlyReason = skillReadOnlyReason(
                    skill,
                    skillCollections
                  );
                  const deleteBlockedReason = skillDeleteBlockedReason(
                    skill,
                    knownCollections,
                    agentSkillUses
                  );
                  return (
                    <Tr key={skill.id} {...getTrProps({ item: skill })}>
                      <TableRowContentWithControls
                        {...tableControls}
                        item={skill}
                        rowIndex={rowIndex}
                      >
                        <Td {...getTdProps({ columnKey: "name" })}>
                          <Flex
                            spaceItems={{ default: "spaceItemsSm" }}
                            alignItems={{ default: "alignItemsCenter" }}
                          >
                            <FlexItem>
                              <Link
                                {...to(
                                  generatePath(DevPaths.skillDetails, {
                                    skillId: String(skill.id),
                                  })
                                )}
                              >
                                {skill.name}
                              </Link>
                              <NotReadyMarker
                                title={t("agentic.skill.notReadyTitle")}
                                readiness={skill.readiness}
                              />
                            </FlexItem>
                            {skill.loadPolicy === "rule" && (
                              <FlexItem>
                                <Label variant="outline" isCompact>
                                  {t("agentic.skill.loadPolicy.rule")}
                                </Label>
                              </FlexItem>
                            )}
                          </Flex>
                        </Td>
                        <Td
                          {...getTdProps({ columnKey: "description" })}
                          modifier="truncate"
                          tooltip={skill.description}
                        >
                          {skill.description}
                        </Td>
                        <Td
                          {...getTdProps({ columnKey: "source" })}
                          modifier="nowrap"
                        >
                          {sourceLabel(skill.sourceType)}
                        </Td>
                        <Td {...getTdProps({ columnKey: "usage" })}>
                          <SkillUsageSummary
                            skill={skill}
                            collections={knownCollections}
                            isLoadingCollections={isLoadingCollections}
                            to={to(
                              generatePath(DevPaths.skillDetails, {
                                skillId: String(skill.id),
                              }),
                              "?tab=usage"
                            )}
                          />
                        </Td>
                        {canManageSkills && (
                          <Td isActionCell>
                            <ActionsColumn
                              items={[
                                {
                                  title: t("actions.edit"),
                                  onClick: () => setFormModalState(skill),
                                  ...disabledActionProps(
                                    readOnlyReason,
                                    undefined,
                                    `skills-table-row-${skill.id}-edit`
                                  ),
                                },
                                { isSeparator: true },
                                {
                                  title: t("actions.delete"),
                                  onClick: () => requestDelete(skill),
                                  ...deleteActionProps(
                                    readOnlyReason ?? deleteBlockedReason,
                                    `skills-table-row-${skill.id}-delete`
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
            idPrefix="skills-table"
            isTop={false}
            paginationProps={paginationProps}
          />
        </div>
      </ConditionalRender>

      <SkillModal
        isOpen={formModalState !== null}
        formKey={formKey}
        skill={skillToUpdate}
        onClose={() => setFormModalState(null)}
      />

      <ImportSkillModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
      />

      {deleteDialog}
    </PageSection>
  );
};
