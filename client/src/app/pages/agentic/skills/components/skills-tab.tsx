import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath, useNavigate } from "react-router";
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
import { Skill, SkillSourceType } from "@app/agentic";
import { useHasSomeScopes } from "@app/auth";
import { FilterToolbar, FilterType } from "@app/components/FilterToolbar";
import { KebabDropdown } from "@app/components/KebabDropdown";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { NotificationsContext } from "@app/components/NotificationsContext";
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
  useDeleteSkillMutation,
  useFetchAgentUses,
  useFetchSkillCollections,
  useFetchSkills,
} from "@app/queries/agentic";
import { agenticSkillsWriteScopes } from "@app/scopes";
import { MAX_SKILL_FILE_BYTES, SKILL_FILE_TYPES } from "@app/utils/skills";

import { skillDeleteBlockedReason, skillReadOnlyReason } from "../skill-usage";
import { SkillUsageSummary } from "../skill-usage-summary";

import { SkillFile } from "./skill-form";
import { SkillModal } from "./skill-modal";

const SOURCE_TYPES: SkillSourceType[] = ["inline", "git", "oci"];

const readText = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });

export const SkillsTab: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pushNotification } = React.useContext(NotificationsContext);
  const canManageSkills = useHasSomeScopes(agenticSkillsWriteScopes);

  const { skills, isLoading, fetchError, refetch } = useFetchSkills();
  const {
    skillCollections,
    isLoading: isLoadingCollections,
    fetchError: collectionsError,
  } = useFetchSkillCollections();
  const knownCollections =
    isLoadingCollections || collectionsError != null
      ? undefined
      : skillCollections;
  const { agentUses, isLoading: isLoadingAgentUses } = useFetchAgentUses();

  const [formModalState, setFormModalState, formKey] = useFormModalState<
    "create" | Skill
  >();
  const skillToUpdate = formModalState !== "create" ? formModalState : null;
  const createButtonRef = React.useRef<HTMLButtonElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [importedFile, setImportedFile] = React.useState<SkillFile>();
  const create = (file?: SkillFile) => {
    setImportedFile(file);
    setFormModalState("create");
  };
  const chooseFile = () => fileInputRef.current?.click();
  const onFileChosen = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // So the same file can be picked again.
    event.target.value = "";
    if (file == null) return;
    const notImported = (message?: string) =>
      pushNotification({
        title: t("agentic.skill.importFailed", { name: file.name }),
        message,
        variant: "danger",
      });
    // `accept` is only a hint to the browser.
    const extensions = Object.values(SKILL_FILE_TYPES).flat();
    if (
      !Object.keys(SKILL_FILE_TYPES).includes(file.type) &&
      !extensions.some((ext) => file.name.toLowerCase().endsWith(ext))
    ) {
      notImported(t("agentic.skill.validation.contentUploadType"));
      return;
    }
    if (file.size > MAX_SKILL_FILE_BYTES) {
      notImported(t("dialog.message.maxfileSize"));
      return;
    }
    let content: string;
    try {
      content = await readText(file);
    } catch {
      notImported();
      return;
    }
    create({ name: file.name, content });
  };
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

  const isStale = fetchError != null && skills.length > 0;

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
            {canManageSkills && (
              <ToolbarGroup variant="action-group">
                <ToolbarItem>
                  <Button
                    ref={createButtonRef}
                    type="button"
                    id="create-skill"
                    variant={ButtonVariant.primary}
                    onClick={() => create()}
                  >
                    {t("agentic.skill.create")}
                  </Button>
                </ToolbarItem>
                <ToolbarItem>
                  <KebabDropdown
                    ariaLabel={t("agentic.skill.toolbarActions")}
                    dropdownItems={[
                      <DropdownItem
                        key="import-skill"
                        id="import-skill"
                        onClick={chooseFile}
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
                <Th {...getThProps({ columnKey: "description" })} width={30} />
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
                      : undefined
                  }
                  actions={
                    canManageSkills && (
                      <>
                        <Button
                          variant={ButtonVariant.primary}
                          onClick={() => create()}
                        >
                          {t("agentic.skill.create")}
                        </Button>
                        <Button
                          variant={ButtonVariant.link}
                          onClick={chooseFile}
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
                  t,
                  skill,
                  skillCollections
                );
                const deleteBlockedReason = skillDeleteBlockedReason(
                  t,
                  skill,
                  knownCollections,
                  agentUses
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
                              to={generatePath(DevPaths.skillDetails, {
                                skillId: String(skill.id),
                              })}
                            >
                              {skill.name}
                            </Link>
                            <NotReadyMarker readiness={skill.readiness} />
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
                          agentUses={agentUses}
                          isLoadingAgentUses={isLoadingAgentUses}
                          to={`${generatePath(DevPaths.skillDetails, {
                            skillId: String(skill.id),
                          })}?tab=usage`}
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
                            actionsToggle={rowActionsToggle(
                              t("actions.rowActionsFor", { name: skill.name })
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
          idPrefix="skills-table"
          isTop={false}
          paginationProps={paginationProps}
        />
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={Object.entries(SKILL_FILE_TYPES).flat(2).join(",")}
        hidden
        aria-hidden
        tabIndex={-1}
        data-testid="import-skill-file"
        onChange={(event) => void onFileChosen(event)}
      />
      <SkillModal
        isOpen={formModalState !== null}
        formKey={formKey}
        skill={skillToUpdate}
        file={importedFile}
        onClose={() => {
          setFormModalState(null);
          // A cancelled import is not offered again by the next Create.
          setImportedFile(undefined);
        }}
        onCreated={({ id }) =>
          navigate(
            `${generatePath(DevPaths.skillDetails, { skillId: id })}?tab=usage`
          )
        }
      />

      {deleteDialog}
    </PageSection>
  );
};
