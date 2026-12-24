import { type FC, useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import {
  Button,
  ButtonVariant,
  Content,
  Divider,
  DividerVariant,
  DropdownItem,
  FormSelect,
  FormSelectOption,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Toolbar,
  ToolbarContent,
  ToolbarGroup,
  ToolbarItem,
} from "@patternfly/react-core";
import {
  PencilAltIcon,
  TagIcon,
  WarningTriangleIcon,
} from "@patternfly/react-icons";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths, Paths } from "@app/Paths";
import { TaskState } from "@app/api/models";
import { getTasksByIds } from "@app/api/rest";
import { useHasSomeScopes } from "@app/auth";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { ConditionalRender } from "@app/components/ConditionalRender";
import { ConditionalTooltip } from "@app/components/ConditionalTooltip";
import {
  FilterToolbar,
  FilterType,
} from "@app/components/FilterToolbar/FilterToolbar";
import { IconWithLabel } from "@app/components/Icons";
import { KebabDropdown } from "@app/components/KebabDropdown";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
  TableRowContentWithControls,
} from "@app/components/TableControls";
import { ToolbarBulkSelector } from "@app/components/ToolbarBulkSelector";
import { DiscoverImportWizard } from "@app/components/discover-import-wizard";
import { OverflowActionMenu } from "@app/components/overflow-action-menu";
import { useBulkSelection } from "@app/hooks/selection/useBulkSelection";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { useFetchApplications } from "@app/queries/applications";
import { useFetchTagsWithTagItems } from "@app/queries/tags";
import { TaskStates, useFetchTaskDashboard } from "@app/queries/tasks";
import {
  ScopeGate,
  applicationsWriteScopes,
  credentialsReadScopes,
  importsWriteScopes,
  tasksReadScopes,
  tasksWriteScopes,
} from "@app/scopes";
import {
  addSeparatorForOverflow,
  filterAndAddSeparator,
} from "@app/utils/grouping";
import { normalizeRisk } from "@app/utils/type-utils";
import { formatPath, universalComparator } from "@app/utils/utils";

import { AnalysisWizard } from "../analysis-wizard/analysis-wizard";
import {
  isTaskCancellable,
  useApplicationActions,
} from "../application-actions/use-application-actions";
import { ImportApplicationsForm } from "../components/import-applications-form";
import {
  DecoratedApplication,
  useDecoratedApplications,
} from "../useDecoratedApplications";

import {
  ColumnAnalysisStatus,
  mapAnalysisStateToLabel,
} from "./components/column-analysis-status";
import { ColumnApplicationName } from "./components/column-application-name";
import { ColumnAssessmentStatus } from "./components/column-assessment-status";
import { ColumnReviewStatus } from "./components/column-review-status";
import { ManageColumnsToolbar } from "./components/manage-columns-toolbar";
import { MIGRATION_COLUMN, useAgenticInventory } from "./use-agentic-inventory";

export const ApplicationsTable: FC = () => {
  const { t } = useTranslation();
  const { pushNotification } = useContext(NotificationsContext);

  const navigate = useNavigate();
  const location = useLocation();

  // ----- State for the modals
  const [isAnalyzeModalOpen, setAnalyzeModalOpen] = useState(false);

  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<string>("json");

  const onChange = (
    _event: React.FormEvent<HTMLSelectElement>,
    value: string
  ) => {
    setSelectedFormat(value);
  };
  const formats = [
    { value: "select one", label: "Select one", disabled: true },
    { value: "json", label: "JSON", disabled: false },
    { value: "yaml", label: "YAML", disabled: false },
  ];

  const [isApplicationImportModalOpen, setIsApplicationImportModalOpen] =
    useState(false);

  const [isDiscoverImportWizardOpen, setIsDiscoverImportWizardOpen] =
    useState(false);

  // ----- Table data fetches and mutations
  const { tagItems } = useFetchTagsWithTagItems();

  const { tasks } = useFetchTaskDashboard(isAnalyzeModalOpen);

  const handleDownload = async () => {
    const ids = selectedRows
      .map((row) => row.tasks.currentAnalyzer?.id)
      .filter((id): id is number => typeof id === "number");

    try {
      const tasks = await getTasksByIds(
        ids,
        selectedFormat === "yaml" ? "yaml" : "json"
      );

      const blob = new Blob([JSON.stringify(tasks, null, 2)], {
        type:
          selectedFormat === "json" ? "application/json" : "application/x-yaml",
      });
      const url = URL.createObjectURL(blob);
      const downloadLink = document.createElement("a");
      downloadLink.href = url;
      downloadLink.download = `logs - ${ids}.${selectedFormat}`;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);
      URL.revokeObjectURL(url);

      setIsDownloadModalOpen(false);
    } catch (error) {
      setIsDownloadModalOpen(false);
      console.error("Error fetching tasks:", error);
      pushNotification({
        title: "download failed",
        variant: "danger",
      });
    }
  };

  // TODO: Perf concerns for this query: https://github.com/konveyor/tackle2-ui/issues/2350
  const {
    data: baseApplications,
    isFetching: isFetchingApplications,
    error: applicationsFetchError,
  } = useFetchApplications();

  const {
    applications,
    applicationNames,
    referencedArchetypeRefs,
    referencedBusinessServiceRefs,
    referencedPlatformRefs,
  } = useDecoratedApplications(baseApplications, tasks);
  const agentic = useAgenticInventory({
    applications,
    onStarted: () => toolbarBulkSelectorProps.onSelectNone(),
  });
  const actions = useApplicationActions();

  // ----- Table controls
  const tableControls = useLocalTableControls({
    tableName: "applications",
    idProperty: "id",
    dataNameProperty: "name",
    items: applications || [],
    columnNames: {
      name: "Name",
      businessService: "Business Service",
      assessment: "Assessment",
      review: "Review",
      analysis: "Analysis",
      // Leave the column out rather than hide it. The browser saves a hidden
      // column, so it would stay hidden when the user may see it later.
      ...((agentic.isEnabled
        ? { [MIGRATION_COLUMN]: agentic.columnTitle }
        : {}) as Record<typeof MIGRATION_COLUMN, string>),
      tags: "Tags",
      effort: "Effort",
    },
    isFilterEnabled: true,
    isSortEnabled: true,
    isPaginationEnabled: true,
    persistTo: {
      filter: "urlParams",
      pagination: "sessionStorage",
      sort: "sessionStorage",
    },
    isLoading: isFetchingApplications,
    sortableColumns: [
      "name",
      "businessService",
      "tags",
      "effort",
      "analysis",
      MIGRATION_COLUMN,
    ],
    initialSort: { columnKey: "name", direction: "asc" },
    initialColumns: {
      name: { isIdentity: true },
    },
    getSortValues: (app) => ({
      name: app.name,
      businessService: app.businessService?.name || "",
      tags: app.tags?.length || 0,
      effort: app.effort || 0,
      analysis: mapAnalysisStateToLabel(
        (app.tasks.currentAnalyzer?.state as TaskState) || "No task",
        t
      ),
      [MIGRATION_COLUMN]: agentic.sortValue(app),
    }),
    filterCategories: [
      {
        categoryKey: "name",
        title: t("terms.name"),
        type: FilterType.multiselect,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.name").toLowerCase(),
          }) + "...",
        selectOptions: applicationNames.map((name) => ({
          key: name,
          value: name,
        })),
        matcher: (filter: string, app: DecoratedApplication) =>
          app.name === filter,
      },
      {
        categoryKey: "archetypes",
        title: t("terms.archetypes"),
        type: FilterType.multiselect,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.archetypes").toLowerCase(),
          }) + "...",
        selectOptions: referencedArchetypeRefs.map(({ name }) => ({
          key: name,
          value: name,
        })),
        logicOperator: "OR",
        getItemValue: (app) => {
          const archetypeNames = app?.archetypes
            ?.map((archetype) => archetype.name)
            .join("");
          return archetypeNames || "";
        },
      },
      {
        categoryKey: "platforms",
        title: t("terms.sourcePlatforms"),
        type: FilterType.multiselect,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.sourcePlatforms").toLowerCase(),
          }) + "...",
        selectOptions: referencedPlatformRefs.map(({ name }) => ({
          key: name,
          value: name,
        })),
        logicOperator: "OR",
        getItemValue: (app) => app.platform?.name ?? "",
      },
      {
        categoryKey: "businessService",
        title: t("terms.businessService"),
        type: FilterType.multiselect,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.businessService").toLowerCase(),
          }) + "...",
        selectOptions: referencedBusinessServiceRefs.map(({ name }) => ({
          key: name,
          value: name,
        })),
        getItemValue: (app) => app.businessService?.name ?? "",
      },
      {
        categoryKey: "identities",
        title: t("terms.credentialType"),
        type: FilterType.multiselect,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.credentialType").toLowerCase(),
          }) + "...",
        selectOptions: [
          { value: "source", label: "Source" },
          { value: "maven", label: "Maven" },
          { value: "proxy", label: "Proxy" },
        ],
        getItemValue: (app) => {
          const identityKinds = app.direct.identities
            ?.map(({ kind }) => kind as string)
            ?.filter(Boolean)
            ?.join("^");

          return identityKinds ?? "";
        },
      },
      {
        categoryKey: "repository",
        title: t("terms.repositoryType"),
        type: FilterType.select,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.repositoryType").toLowerCase(),
          }) + "...",
        selectOptions: [
          { value: "git", label: "Git" },
          { value: "subversion", label: "Subversion" },
        ],
        getItemValue: (item) => item?.repository?.kind ?? "",
      },
      {
        categoryKey: "binary",
        title: t("terms.artifact"),
        type: FilterType.select,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.artifact").toLowerCase(),
          }) + "...",
        selectOptions: [
          { value: "binary", label: t("terms.artifactAssociated") },
          { value: "none", label: t("terms.artifactNotAssociated") },
        ],
        getItemValue: (item) => {
          const hasBinary =
            item.binary !== "::" && item.binary?.match(/.+:.+:.+/)
              ? "binary"
              : "none";
          return hasBinary;
        },
      },
      {
        categoryKey: "tags",
        title: t("terms.tags"),
        type: FilterType.multiselect,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.tagName").toLowerCase(),
          }) + "...",
        selectOptions: tagItems.map(({ name, tagName, categoryName }) => ({
          value: name,
          label: tagName,
          chipLabel: tagName,
          groupLabel: categoryName,
        })),
        /**
         * Create a single string from an Application's Tags that can be used to
         * match against the `selectOptions`'s values (here on the client side)
         */
        getItemValue: (item) => {
          const appTagItems = item?.tags
            ?.map(({ id }) => tagItems.find((item) => id === item.id))
            .filter(Boolean);

          const matchString = !appTagItems
            ? ""
            : appTagItems.map(({ name }) => name).join("^");

          return matchString;
        },
      },
      {
        categoryKey: "risk",
        title: t("terms.risk"),
        type: FilterType.multiselect,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.risk").toLowerCase(),
          }) + "...",
        selectOptions: [
          { value: "green", label: t("risks.low") },
          { value: "yellow", label: t("risks.medium") },
          { value: "red", label: t("risks.high") },
          { value: "unknown", label: t("risks.unknown") },
          { value: "unassessed", label: t("risks.unassessed") },
        ],
        getItemValue: (item) => normalizeRisk(item.risk) ?? "",
      },
      {
        categoryKey: "analysis",
        title: t("terms.analysis"),
        type: FilterType.multiselect,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.analysis").toLowerCase(),
          }) + "...",

        selectOptions: applications
          .map((a) => {
            const value = a.tasks.currentAnalyzer?.state || "No task";
            const label = mapAnalysisStateToLabel(value as TaskState, t);
            return { value, label };
          })
          .filter((v, i, a) => a.findIndex((v2) => v2.label === v.label) === i)
          .sort((a, b) => universalComparator(a.label, b.label)),
        getItemValue: (item) => item.tasks.currentAnalyzer?.state || "No task",
      },
      ...agentic.filterCategories,
    ],

    initialItemsPerPage: 10,
    hasActionsColumn: false,
    isSelectionEnabled: true,
  });

  const {
    filteredItems,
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
      getColumnVisibility,
    },
    columnState,
  } = tableControls;
  const showMigrationColumn =
    agentic.isEnabled && getColumnVisibility(MIGRATION_COLUMN);
  // The widths with the Migration column must stay under 100% in total, or the
  // browser squeezes every column.
  const widths = showMigrationColumn
    ? ({
        name: 25,
        businessService: 10,
        assessment: 10,
        review: 10,
        analysis: 10,
        migration: 20,
        tags: undefined,
        effort: undefined,
      } as const)
    : ({
        name: 25,
        businessService: 15,
        assessment: 15,
        review: 15,
        analysis: 25,
        migration: 20,
        tags: 10,
        effort: 10,
      } as const);
  const shortColumnModifier = showMigrationColumn ? "fitContent" : undefined;
  // The saved columns may include the Migration column of an earlier visit.
  const manageableColumns = columnState.columns.filter(
    ({ id }) => agentic.isEnabled || id !== MIGRATION_COLUMN
  );

  const {
    selectedItems: selectedRows,
    propHelpers: { toolbarBulkSelectorProps, getSelectCheckboxTdProps },
  } = useBulkSelection({
    isEqual: (a, b) => a.id === b.id,
    // TODO: Pass `items` to also enable "select all items" if needed
    // items: applications,
    filteredItems,
    currentPageItems,
  });

  const clearFilters = () => {
    const currentPath = location.pathname;
    const newSearch = new URLSearchParams(location.search);
    newSearch.delete("filters");
    navigate({ pathname: currentPath, search: newSearch.toString() });
    filterToolbarProps.setFilterValues({});
  };

  const importWriteAccess = useHasSomeScopes(importsWriteScopes);
  const applicationWriteAccess = useHasSomeScopes(applicationsWriteScopes);
  const credentialsReadAccess = useHasSomeScopes(credentialsReadScopes);
  const tasksReadAccess = useHasSomeScopes(tasksReadScopes);
  const tasksWriteAccess = useHasSomeScopes(tasksWriteScopes);

  // The row has its own Edit button.
  const rowActionGroups = (application: DecoratedApplication) => {
    const [editGroup, ...groups] = actions.getActionGroups(
      application,
      agentic.rowActions(application)
    );
    return [
      editGroup.map(
        (edit) =>
          edit && {
            ...edit,
            "aria-label": t("actions.edit"),
            variant: "plain" as const,
            icon: <PencilAltIcon />,
            isShared: true,
            ouiaId: "pencil-action",
            useOnlyIconWhenShared: true,
            tooltipProps: { content: t("actions.edit") },
          }
      ),
      ...groups,
    ];
  };

  const toolbarKebabItems = filterAndAddSeparator(
    (index) => (
      <Divider key={`breakpoint-${index}`} component={DividerVariant.li} />
    ),
    [
      [
        importWriteAccess && (
          <DropdownItem
            key="import-applications"
            component="button"
            onClick={() => setIsApplicationImportModalOpen(true)}
          >
            {t("actions.importFromCsv")}
          </DropdownItem>
        ),
        importWriteAccess && (
          <DropdownItem
            key="manage-import-applications"
            onClick={() => {
              navigate(Paths.applicationsImports);
            }}
          >
            {t("actions.manageApplicationImports")}
          </DropdownItem>
        ),
        importWriteAccess && tasksWriteAccess && (
          <DropdownItem
            key="discover-import-applications"
            onClick={() => setIsDiscoverImportWizardOpen(true)}
          >
            {t("actions.discoverApplications")}
          </DropdownItem>
        ),
      ],
      [
        ...agentic.toolbarItems(selectedRows),
        applicationWriteAccess && tasksReadAccess && tasksWriteAccess && (
          <DropdownItem
            key="applications-bulk-cancel"
            isDisabled={
              !selectedRows.some((application: DecoratedApplication) =>
                isTaskCancellable(application)
              )
            }
            onClick={() => actions.cancelAnalyses(selectedRows)}
          >
            {t("actions.cancelAnalysis")}
          </DropdownItem>
        ),
        applicationWriteAccess && (
          <DropdownItem
            key="analysis-bulk-download"
            isDisabled={
              !selectedRows.some(
                (application: DecoratedApplication) =>
                  application.tasks.currentAnalyzer?.id !== undefined
              )
            }
            onClick={() => {
              setIsDownloadModalOpen(true);
            }}
          >
            {t("actions.download", { what: "analysis details" })}
          </DropdownItem>
        ),
        applicationWriteAccess && credentialsReadAccess && (
          <DropdownItem
            key="manage-applications-credentials"
            isDisabled={selectedRows.length < 1}
            onClick={() => actions.manageCredentials(selectedRows)}
          >
            {t("actions.manageCredentials")}
          </DropdownItem>
        ),
      ],
      [
        // TODO: Add this back when we can handle the change source platform operation in bulk (#2509)
        // applicationWriteAccess && (
        //   <DropdownItem
        //     key="change-source-platform-applications"
        //     isDisabled={true}
        //     onClick={() => handleChangeSourcePlatform(selectedRows)}
        //   >
        //     {t("actions.changeSourcePlatform")}
        //   </DropdownItem>
        // ),
        applicationWriteAccess && (
          <DropdownItem
            key="retrieve-configurations-bulk"
            isDisabled={
              selectedRows.length < 1 ||
              !selectedRows.some((app) => app.platform?.id)
            }
            onClick={() => actions.retrieveConfigurations(selectedRows)}
          >
            {t("actions.retrieveConfigurations")}
          </DropdownItem>
        ),
        // TODO: Add this back when we can handle the generate operation in bulk
        // applicationWriteAccess && tasksWriteAccess && (
        //   <DropdownItem
        //     key="generate-assets-for-applications"
        //     component="button"
        //     isDisabled={selectedRows.length < 1}
        //     onClick={() => handleGenerateAssetsBulk(selectedRows)}
        //   >
        //     {t("actions.generateAssets")}
        //   </DropdownItem>
        // ),
      ],
      [
        applicationWriteAccess && (
          <DropdownItem
            key="applications-bulk-delete"
            isDisabled={selectedRows.length < 1}
            isDanger
            onClick={() => actions.deleteApplications(selectedRows)}
          >
            {t("actions.delete")}
          </DropdownItem>
        ),
      ],
    ]
  );

  /**
   * Analysis on the selected applications should be allowed if:
   *   - At least 1 application is selected
   *   - No analysis is in-flight for the selected applications (only 1 analysis at a time)
   */
  const isAnalyzingAllowed = () => {
    if (selectedRows.length === 0) {
      return false;
    }

    const currentAnalyzerTasksForSelected = selectedRows
      .flatMap((app) => app.tasks.currentAnalyzer)
      .filter(Boolean);

    return (
      currentAnalyzerTasksForSelected.length === 0 ||
      currentAnalyzerTasksForSelected.every(({ state }) =>
        TaskStates.Terminal.includes(state ?? "")
      )
    );
  };

  const selectedRowsHaveExistingAnalysis = selectedRows.some(
    (app) => !!app.tasks.currentAnalyzer
  );

  // TODO: Add this back when we can handle the change source platform operation in bulk (#2509)
  // const handleChangeSourcePlatform = (_apps: DecoratedApplication[]) => {
  //   console.log("change source platform coming with #2509");
  // };

  return (
    <ConditionalRender
      when={
        !!isFetchingApplications && !(applications || applicationsFetchError)
      }
      then={<AppPlaceholder />}
    >
      <div
        style={{
          backgroundColor:
            "var(--pf-t--global--background--color--primary--default)",
        }}
      >
        {agentic.alerts(filterToolbarProps)}
        <Toolbar {...toolbarProps} clearAllFilters={clearFilters}>
          <ToolbarContent>
            <ToolbarBulkSelector {...toolbarBulkSelectorProps} />
            <FilterToolbar<DecoratedApplication, string>
              {...filterToolbarProps}
            />
            <ToolbarGroup variant="action-group">
              <ToolbarItem>
                <ScopeGate requiredScopes={applicationsWriteScopes}>
                  <Button
                    type="button"
                    id="create-application"
                    aria-label="Create Application"
                    variant={ButtonVariant.primary}
                    onClick={actions.createApplication}
                  >
                    {t("actions.createNew")}
                  </Button>
                </ScopeGate>
              </ToolbarItem>
              <ToolbarItem>
                <ScopeGate requiredScopes={tasksWriteScopes}>
                  <ToolbarItem>
                    <ConditionalTooltip
                      isTooltipEnabled={selectedRowsHaveExistingAnalysis}
                      content={
                        "An analysis for one or more of the selected applications exists. This operation will overwrite pre-existing analysis data."
                      }
                    >
                      <Button
                        icon={
                          selectedRowsHaveExistingAnalysis ? (
                            <WarningTriangleIcon />
                          ) : null
                        }
                        type="button"
                        id="analyze-application"
                        aria-label="Analyze Application"
                        variant={ButtonVariant.primary}
                        onClick={() => {
                          setAnalyzeModalOpen(true);
                        }}
                        isDisabled={!isAnalyzingAllowed()}
                      >
                        {t("actions.analyze")}
                      </Button>
                    </ConditionalTooltip>
                  </ToolbarItem>
                </ScopeGate>
              </ToolbarItem>
            </ToolbarGroup>
            <ToolbarGroup variant="action-group-plain">
              {toolbarKebabItems.length ? (
                <ToolbarItem id="toolbar-kebab">
                  <KebabDropdown
                    dropdownItems={toolbarKebabItems}
                    ariaLabel="Application actions"
                  />
                </ToolbarItem>
              ) : (
                <></>
              )}
              <ManageColumnsToolbar
                columns={manageableColumns}
                setColumns={(saved) =>
                  // Columns that the dialog does not offer keep their saved
                  // choice.
                  columnState.setColumns(
                    columnState.columns.map(
                      (column) =>
                        saved.find(({ id }) => id === column.id) ?? column
                    )
                  )
                }
                defaultColumns={columnState.defaultColumns}
              />
            </ToolbarGroup>

            <ToolbarItem {...paginationToolbarItemProps}>
              <SimplePagination
                idPrefix="app-assessments-table"
                isTop
                paginationProps={paginationProps}
              />
            </ToolbarItem>
          </ToolbarContent>
        </Toolbar>
        <Table {...tableProps} aria-label="App assessments table">
          <Thead>
            <Tr>
              <TableHeaderContentWithControls {...tableControls}>
                {getColumnVisibility("name") && (
                  <Th
                    {...getThProps({ columnKey: "name" })}
                    width={widths.name}
                  />
                )}
                {getColumnVisibility("businessService") && (
                  <Th
                    {...getThProps({ columnKey: "businessService" })}
                    width={widths.businessService}
                  />
                )}
                {getColumnVisibility("assessment") && (
                  <Th
                    {...getThProps({ columnKey: "assessment" })}
                    width={widths.assessment}
                  />
                )}
                {getColumnVisibility("review") && (
                  <Th
                    {...getThProps({ columnKey: "review" })}
                    width={widths.review}
                  />
                )}
                {getColumnVisibility("analysis") && (
                  <Th
                    {...getThProps({ columnKey: "analysis" })}
                    width={widths.analysis}
                  />
                )}
                {showMigrationColumn && (
                  <Th
                    {...getThProps({ columnKey: MIGRATION_COLUMN })}
                    width={widths.migration}
                  />
                )}
                {getColumnVisibility("tags") && (
                  <Th
                    {...getThProps({ columnKey: "tags" })}
                    width={widths.tags}
                    modifier={shortColumnModifier}
                  />
                )}
                {getColumnVisibility("effort") && (
                  <Th
                    {...getThProps({ columnKey: "effort" })}
                    width={widths.effort}
                    modifier={shortColumnModifier}
                    info={{
                      tooltip: `${t("message.applicationEffortTooltip")}`,
                    }}
                  />
                )}
                <Th screenReaderText={t("actions.rowActions")} />
              </TableHeaderContentWithControls>
            </Tr>
          </Thead>
          <ConditionalTableBody
            isLoading={isFetchingApplications}
            isError={!!applicationsFetchError}
            isNoData={currentPageItems.length === 0}
            noDataEmptyState={
              <NoDataEmptyState
                title={t("composed.noDataStateTitle", {
                  what: t("terms.applications").toLowerCase(),
                })}
                description={t("composed.noDataStateBody", {
                  how: t("terms.create"),
                  what: t("terms.application").toLowerCase(),
                })}
              />
            }
            numRenderedColumns={numRenderedColumns}
          >
            <Tbody>
              {currentPageItems?.map((application, rowIndex) => (
                <Tr key={application.id} {...getTrProps({ item: application })}>
                  <TableRowContentWithControls
                    {...tableControls}
                    getSelectCheckboxTdProps={getSelectCheckboxTdProps}
                    item={application}
                    rowIndex={rowIndex}
                  >
                    {getColumnVisibility("name") && (
                      <Td
                        width={widths.name}
                        {...getTdProps({ columnKey: "name" })}
                        modifier="truncate"
                      >
                        <ColumnApplicationName
                          application={application}
                          to={
                            application.id != null
                              ? formatPath(DevPaths.applicationDetails, {
                                  applicationId: application.id,
                                })
                              : undefined
                          }
                        />
                      </Td>
                    )}
                    {getColumnVisibility("businessService") && (
                      <Td
                        width={widths.businessService}
                        {...getTdProps({ columnKey: "businessService" })}
                        modifier="truncate"
                      >
                        {application.direct.businessService ? (
                          application.direct.businessService.name
                        ) : (
                          <></>
                        )}
                      </Td>
                    )}
                    {getColumnVisibility("assessment") && (
                      <Td
                        width={widths.assessment}
                        modifier="truncate"
                        {...getTdProps({ columnKey: "assessment" })}
                      >
                        <ColumnAssessmentStatus
                          application={application}
                          key={`${application?.id}-assessment-status`}
                        />
                      </Td>
                    )}
                    {getColumnVisibility("review") && (
                      <Td
                        width={widths.review}
                        modifier="truncate"
                        {...getTdProps({ columnKey: "review" })}
                      >
                        <ColumnReviewStatus
                          application={application}
                          key={`${application?.id}-review-status`}
                        />
                      </Td>
                    )}
                    {getColumnVisibility("analysis") && (
                      <Td
                        width={widths.analysis}
                        modifier="truncate"
                        {...getTdProps({ columnKey: "analysis" })}
                      >
                        <ColumnAnalysisStatus
                          state={
                            application.tasks.currentAnalyzer?.state ||
                            "No task"
                          }
                        />
                      </Td>
                    )}
                    {showMigrationColumn && (
                      <Td
                        width={widths.migration}
                        modifier="wrap"
                        {...getTdProps({ columnKey: MIGRATION_COLUMN })}
                      >
                        {agentic.cell(application)}
                      </Td>
                    )}
                    {getColumnVisibility("tags") && (
                      <Td
                        width={widths.tags}
                        modifier={shortColumnModifier ?? "truncate"}
                        {...getTdProps({ columnKey: "tags" })}
                      >
                        <IconWithLabel
                          icon={<TagIcon />}
                          label={application.tags ? application.tags.length : 0}
                        />
                      </Td>
                    )}
                    {getColumnVisibility("effort") && (
                      <Td
                        width={widths.effort}
                        modifier={shortColumnModifier ?? "truncate"}
                        {...getTdProps({ columnKey: "effort" })}
                      >
                        {application?.effort ?? "-"}
                      </Td>
                    )}
                    <Td isActionCell>
                      <OverflowActionMenu
                        toggleId="row-actions"
                        toggleAriaLabel={t("actions.rowActions")}
                        shouldFocusToggleOnSelect
                        items={addSeparatorForOverflow(
                          (index, isShared) => ({
                            isSeparator: true,
                            itemKey: `separator-${index}`,
                            isShared,
                          }),
                          rowActionGroups(application)
                        )}
                      />
                    </Td>
                  </TableRowContentWithControls>
                </Tr>
              ))}
            </Tbody>
          </ConditionalTableBody>
        </Table>
        <SimplePagination
          idPrefix="app-assessments-table"
          isTop={false}
          paginationProps={paginationProps}
        />
      </div>

      {actions.modals}
      {agentic.modals}

      {isAnalyzeModalOpen && (
        <AnalysisWizard
          applications={selectedRows}
          isOpen={true}
          onClose={() => {
            setAnalyzeModalOpen(false);
          }}
        />
      )}
      <DiscoverImportWizard
        isOpen={isDiscoverImportWizardOpen}
        onClose={() => setIsDiscoverImportWizardOpen(false)}
      />

      <Modal
        isOpen={isApplicationImportModalOpen}
        variant="medium"
        onClose={() => setIsApplicationImportModalOpen((current) => !current)}
      >
        <ModalHeader title={t("dialog.title.importApplicationFile")} />
        <ModalBody>
          <ImportApplicationsForm
            onSaved={() => {
              setIsApplicationImportModalOpen(false);
            }}
          />
        </ModalBody>
      </Modal>

      <Modal
        variant="small"
        isOpen={isDownloadModalOpen}
        onClose={() => setIsDownloadModalOpen(false)}
      >
        <ModalHeader
          title={t("actions.download", { what: "analysis details" })}
        />
        <ModalBody>
          <Content>{"Select format"}</Content>
          <FormSelect
            value={selectedFormat}
            onChange={onChange}
            aria-label="FormSelect Input"
            ouiaId="BasicFormSelect"
          >
            {formats.map((option, index) => (
              <FormSelectOption
                isDisabled={option.disabled}
                key={index}
                value={option.value}
                label={option.label}
              />
            ))}
          </FormSelect>
        </ModalBody>
        <ModalFooter>
          <Button key="confirm" variant="primary" onClick={handleDownload}>
            Download
          </Button>
          <Button
            key="cancel"
            variant="link"
            onClick={() => setIsDownloadModalOpen(false)}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>
    </ConditionalRender>
  );
};
