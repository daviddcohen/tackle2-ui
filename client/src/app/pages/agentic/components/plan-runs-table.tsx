import * as React from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import {
  Content,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import {
  CurrentStage,
  PlanRun,
  getOrderedStageRuns,
  planRunDurationSeconds,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import {
  failureReasonAtStage,
  failureReasonText,
} from "@app/agentic/run-outcome";
import { useHasSomeScopes } from "@app/auth";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { FilterCategory, FilterToolbar } from "@app/components/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
  TableRowContentWithControls,
} from "@app/components/TableControls";
import { ToolbarBulkSelector } from "@app/components/ToolbarBulkSelector";
import {
  AgenticFetchAlert,
  AgenticFetchError,
} from "@app/components/agentic-fetch-error";
import { useBulkSelection } from "@app/hooks/selection/useBulkSelection";
import {
  useLocalTableControlDerivedState,
  useTableControlProps,
  useTableControlState,
} from "@app/hooks/table-controls";
import { applicationDetailsPath } from "@app/pages/applications/paths";
import { useFetchArchetypes } from "@app/queries/archetypes";
import {
  agenticWorkflowRunsCancelScopes,
  agenticWorkflowRunsCreateScopes,
  agenticWorkflowRunsDeleteScopes,
} from "@app/scopes";
import { formatTableDate } from "@app/utils/utils";

import { planRunPath } from "../paths";
import {
  planRunsFilterKeys,
  planRunsPersistenceKeyPrefix,
} from "../plan-runs/plan-runs-paths";

import { RunStatus, StatusReason } from "./agentic-status";
import { DurationValue } from "./duration-value";
import {
  PlanRunRow,
  PlanRunSortColumn,
  PlanRunsScope,
  isNotStarted,
  planRunFilterCategories,
  planRunRows,
  planRunSortValues,
} from "./plan-run-rows";
import { PlanRunsBulkActions } from "./plan-runs-bulk-actions";
import { useRunMigrationPlanDialog } from "./run-migration-plan/run-migration-plan-dialog";

export const planRunStatusDetail = (
  t: TFunction,
  run: PlanRun,
  currentStage?: CurrentStage
): React.ReactNode => {
  const stage = currentStage;
  switch (run.status) {
    case "Running":
      return stage == null
        ? undefined
        : t("agentic.common.stagePosition", {
            position: stage.position,
            total: stage.total,
            stage: stage.stageRun.name,
          });
    case "AwaitingApproval":
      return stage == null
        ? undefined
        : t("agentic.planRunsTable.approvalNeeded", {
            stage: stage.stageRun.name,
          });
    case "Failed":
      return stage?.stageRun.name;
    case "Canceled": {
      // A run canceled at an approval has no canceled stage, so this names the
      // last stage that ran.
      if (stage != null) {
        return t("agentic.planRunsTable.stoppedAt", {
          stage: stage.stageRun.name,
        });
      }
      const lastRan = getOrderedStageRuns(run)
        .filter(({ startedAt }) => startedAt != null)
        .at(-1);
      return lastRan == null
        ? undefined
        : t("agentic.planRunsTable.stoppedAfter", { stage: lastRan.name });
    }
    case "Pending":
    case "Succeeded":
      return undefined;
    default:
      run.status satisfies never;
      return undefined;
  }
};

/** The last word does not break, because its suffix tells repeat runs apart. */
export const PlanRunName: React.FC<{ name: string }> = ({ name }) => {
  const lastWord = name.lastIndexOf("-", name.lastIndexOf("-") - 1) + 1;
  return (
    <>
      {name.slice(0, lastWord)}
      <span className={textStyles.textNowrap}>{name.slice(lastWord)}</span>
    </>
  );
};

/** Leaves out the stage, which the status already names. */
export const planRunFailureReason = (
  t: TFunction,
  run: PlanRun,
  currentStage?: CurrentStage
): string | undefined => {
  if (run.status !== "Failed" || run.failureReason == null) return undefined;
  const reason =
    currentStage != null
      ? failureReasonAtStage(run.failureReason)
      : run.failureReason;
  return reason == null
    ? undefined
    : failureReasonText(reason, t("agentic.common.turnCancelled"));
};

export interface PlanRunsTableProps {
  runs: PlanRun[];
  scope?: PlanRunsScope;
  isLoading?: boolean;
  /** With runs already loaded, this shows as an alert above them. */
  fetchError?: unknown;
  onRetry?: () => void;
  emptyState?: React.ReactNode;
  onRunDialogChange?: (isOpen: boolean) => void;
}

export const PlanRunsTable: React.FC<PlanRunsTableProps> = ({
  runs,
  scope,
  isLoading = false,
  fetchError,
  onRetry,
  emptyState,
  onRunDialogChange,
}) => {
  const { t } = useTranslation();
  const showApplication = scope !== "application";
  const showPlan = scope !== "plan";

  const rows = React.useMemo(() => planRunRows(runs), [runs]);

  const canDelete = useHasSomeScopes(agenticWorkflowRunsDeleteScopes);
  const canManageRuns = useHasSomeScopes(agenticWorkflowRunsCreateScopes);
  const canDecide = capabilities.stageApproval && canManageRuns;
  const canCancel =
    useHasSomeScopes(agenticWorkflowRunsCancelScopes) && capabilities.runCancel;
  const runDialog = useRunMigrationPlanDialog({
    onStarted: () => toolbarBulkSelectorProps.onSelectNone(),
    onOpenChange: onRunDialogChange,
  });
  const isSelectable =
    runDialog.open != null || canDelete || canDecide || canCancel;

  const columnNames = {
    name: t("terms.name"),
    application: t("terms.application"),
    plan: t("agentic.entity.migrationPlan"),
    status: t("terms.status"),
    started: t("terms.started"),
    duration: t("terms.duration"),
  };
  const numDataColumns = 4 + (showApplication ? 1 : 0) + (showPlan ? 1 : 0);

  // The table controls are composed by hand because the filters need the values
  // in the URL, and the Duration sort needs the direction.
  const controlArgs = {
    persistTo: "urlParams" as const,
    persistenceKeyPrefix: planRunsPersistenceKeyPrefix,
    tableName: "plan-runs-table",
    idProperty: "id" as const,
    dataNameProperty: "id" as const,
    items: rows,
    columnNames,
    forceNumRenderedColumns: numDataColumns + (isSelectable ? 1 : 0),
    isFilterEnabled: true as const,
    filterCategories: [] as FilterCategory<PlanRunRow, string>[],
    isSortEnabled: true as const,
    sortableColumns: [
      "name",
      "application",
      "plan",
      "status",
      "started",
      "duration",
    ] as PlanRunSortColumn[],
    initialSort: { columnKey: "started" as const, direction: "desc" as const },
    isPaginationEnabled: true as const,
    initialItemsPerPage: 10,
    isSelectionEnabled: isSelectable,
    isLoading,
  };
  const controlState = useTableControlState(controlArgs);
  const { filterValues } = controlState.filterState;

  // The runs do not wait for the archetypes. A failed refresh keeps the last
  // ones.
  const hasArchetypeFilter = scope !== "application";
  const {
    archetypes,
    isFetching: isLoadingArchetypes,
    failureCount: archetypesFailureCount,
    error: archetypesError,
  } = useFetchArchetypes(false, hasArchetypeFilter);
  const archetypeValues = filterValues[planRunsFilterKeys.archetype] ?? [];
  // A list filtered by archetype waits for the first answer, so that it never
  // shows unfiltered runs. It does not wait through retries.
  const isWaitingForArchetypes =
    hasArchetypeFilter &&
    archetypeValues.length > 0 &&
    isLoadingArchetypes &&
    archetypesFailureCount === 0;
  const isTableLoading = isLoading || isWaitingForArchetypes;

  const filterCategories = planRunFilterCategories(
    t,
    rows,
    scope,
    hasArchetypeFilter
      ? {
          archetypes:
            archetypesError != null && archetypes.length === 0
              ? undefined
              : archetypes,
          selected: archetypeValues,
        }
      : undefined
  );
  const direction = controlState.sortState.activeSort?.direction ?? "desc";
  // The state returns its own empty categories, so these must come after it.
  const derivedState = useLocalTableControlDerivedState({
    ...controlArgs,
    ...controlState,
    filterCategories,
    getSortValues: (row: PlanRunRow) => planRunSortValues(row, direction),
  });
  const tableControls = useTableControlProps({
    ...controlArgs,
    ...controlState,
    ...derivedState,
    ...controlState.columnState,
    isLoading: isTableLoading,
    filterCategories,
  });
  const {
    currentPageItems,
    filteredItems,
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

  const hasFilters = Object.values(filterValues).some(
    (values) => values != null && values.length > 0
  );
  // The selection covers only the runs that the filters show, so that an action
  // never reaches a hidden run.
  const {
    selectedItems: selected,
    propHelpers: { toolbarBulkSelectorProps, getSelectCheckboxTdProps },
  } = useBulkSelection({
    isEqual: (a: PlanRunRow, b: PlanRunRow) => a.id === b.id,
    ...(hasFilters ? { filteredItems } : { items: filteredItems }),
    currentPageItems,
  });
  const { onSelectNone } = toolbarBulkSelectorProps;
  const filterKey = JSON.stringify(filterValues);
  const lastFilterKey = React.useRef(filterKey);
  React.useEffect(() => {
    if (lastFilterKey.current !== filterKey) {
      lastFilterKey.current = filterKey;
      onSelectNone();
    }
  }, [filterKey, onSelectNone]);

  const isStale = fetchError != null && rows.length > 0;

  return (
    // This block keeps a flex parent from adding gaps between the toolbar and
    // the table.
    <div>
      {isStale && (
        <AgenticFetchAlert
          className={spacing.mbMd}
          title={t("agentic.fetchError.staleTitle")}
          error={fetchError}
          onRetry={onRetry}
        />
      )}
      <Toolbar
        {...toolbarProps}
        numberOfFiltersText={(count) =>
          t("agentic.common.filtersApplied", { count })
        }
      >
        <ToolbarContent>
          {isSelectable && (
            <ToolbarBulkSelector {...toolbarBulkSelectorProps} />
          )}
          <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
          <PlanRunsBulkActions
            selected={selected}
            canDecide={canDecide}
            canCancel={canCancel}
            canDelete={canDelete}
            openRunMigrationPlan={runDialog.open}
          />
          <ToolbarItem {...paginationToolbarItemProps}>
            <SimplePagination
              idPrefix="plan-runs-table"
              isTop
              paginationProps={paginationProps}
            />
          </ToolbarItem>
        </ToolbarContent>
      </Toolbar>
      <Table {...tableProps} aria-label={t("agentic.planRunsTable.label")}>
        <Thead>
          <Tr>
            <TableHeaderContentWithControls {...tableControls}>
              <Th {...getThProps({ columnKey: "name" })} modifier="wrap" />
              {showApplication && (
                <Th
                  {...getThProps({ columnKey: "application" })}
                  modifier="wrap"
                />
              )}
              {showPlan && (
                <Th {...getThProps({ columnKey: "plan" })} modifier="wrap" />
              )}
              <Th {...getThProps({ columnKey: "status" })} modifier="wrap" />
              <Th
                {...getThProps({ columnKey: "started" })}
                modifier="fitContent"
              />
              <Th
                {...getThProps({ columnKey: "duration" })}
                modifier="fitContent"
              />
            </TableHeaderContentWithControls>
          </Tr>
        </Thead>
        <ConditionalTableBody
          isLoading={isTableLoading}
          isError={fetchError != null && !isStale}
          errorEmptyState={
            <AgenticFetchError error={fetchError} onRetry={onRetry} />
          }
          isNoData={currentPageItems.length === 0}
          noDataEmptyState={
            rows.length > 0 ? (
              <NoDataEmptyState
                title={t("message.noResultsFoundTitle")}
                description={t("message.noResultsFoundBody")}
              />
            ) : (
              emptyState
            )
          }
          numRenderedColumns={numRenderedColumns}
        >
          <Tbody>
            {currentPageItems.map((row, rowIndex) => {
              const notStarted = isNotStarted(row.run);
              const holdReason = row.run.heldReason ?? row.run.waitingReason;
              return (
                <Tr key={row.id} {...getTrProps({ item: row })}>
                  <TableRowContentWithControls
                    {...tableControls}
                    getSelectCheckboxTdProps={
                      isSelectable ? getSelectCheckboxTdProps : undefined
                    }
                    item={row}
                    rowIndex={rowIndex}
                  >
                    <Td {...getTdProps({ columnKey: "name" })}>
                      <Link to={planRunPath(row.id)}>
                        <PlanRunName name={row.run.name} />
                      </Link>
                    </Td>
                    {showApplication && (
                      <Td {...getTdProps({ columnKey: "application" })}>
                        {row.run.application != null ? (
                          <Link
                            to={applicationDetailsPath(row.run.application.id)}
                          >
                            {row.run.application.name}
                          </Link>
                        ) : (
                          <EmptyTextMessage message={t("terms.none")} />
                        )}
                      </Td>
                    )}
                    {showPlan && (
                      <Td {...getTdProps({ columnKey: "plan" })}>
                        <Link
                          to={generatePath(DevPaths.migrationPlanDetails, {
                            planId: row.run.plan.id,
                          })}
                        >
                          {row.run.plan.name}
                        </Link>
                      </Td>
                    )}
                    <Td {...getTdProps({ columnKey: "status" })}>
                      <RunStatus
                        status={row.run.status}
                        supportingText={planRunStatusDetail(
                          t,
                          row.run,
                          row.currentStage
                        )}
                        reason={planRunFailureReason(
                          t,
                          row.run,
                          row.currentStage
                        )}
                      />
                      {holdReason != null && (
                        <Content component="small">
                          <StatusReason
                            term={
                              row.run.heldReason != null
                                ? t("agentic.execution.onHold")
                                : t("agentic.execution.waitingToStart")
                            }
                            reason={holdReason}
                          />
                        </Content>
                      )}
                    </Td>
                    <Td
                      modifier="nowrap"
                      {...getTdProps({ columnKey: "started" })}
                    >
                      {notStarted || row.run.startedAt == null ? (
                        <EmptyTextMessage message={t("terms.notStarted")} />
                      ) : (
                        formatTableDate(new Date(row.run.startedAt))
                      )}
                    </Td>
                    <Td
                      modifier="nowrap"
                      {...getTdProps({ columnKey: "duration" })}
                    >
                      {notStarted ? null : (
                        <DurationValue
                          seconds={planRunDurationSeconds(row.run)}
                          phase={row.run.status}
                        />
                      )}
                    </Td>
                  </TableRowContentWithControls>
                </Tr>
              );
            })}
          </Tbody>
        </ConditionalTableBody>
      </Table>
      <SimplePagination
        idPrefix="plan-runs-table"
        isTop={false}
        paginationProps={paginationProps}
      />
      {runDialog.modal}
    </div>
  );
};
