import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import { Toolbar, ToolbarContent, ToolbarItem } from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import {
  PlanRun,
  getCurrentStage,
  isAwaitingDecision,
  planRunDurationSeconds,
  startedSortValue,
} from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { FilterToolbar } from "@app/components/FilterToolbar";
import { FilterCategory } from "@app/components/FilterToolbar/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
  TableRowContentWithControls,
} from "@app/components/TableControls";
import {
  AgenticFetchAlert,
  AgenticFetchError,
} from "@app/components/agentic-fetch-error";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { formatTableDate } from "@app/utils/utils";

import { planRunsPersistenceKeyPrefix } from "../plan-runs/plan-runs-paths";

import { RunStatus } from "./agentic-status";
import { CountLink } from "./count-link";
import { DurationValue } from "./duration-value";

const PlanRunStatus: React.FC<{ run: PlanRun }> = ({ run }) => {
  const { t } = useTranslation();
  // A run that waits to start or is held says why, a run at a stage names
  // it. A failed run gets no second line here: its status says enough in a
  // list.
  const current = getCurrentStage(run);
  const status = current?.stageRun.status;
  let supportingText: string | undefined;
  if (run.heldReason != null) {
    supportingText = t("agentic.common.heldReason", {
      reason: run.heldReason,
    });
  } else if (run.waitingReason != null) {
    supportingText = t("agentic.common.waitingToStartReason", {
      reason: run.waitingReason,
    });
  } else if (current != null && isAwaitingDecision(status)) {
    supportingText = t("agentic.planRunsTable.approvalNeeded", {
      stage: current.stageRun.name,
    });
  } else if (
    current != null &&
    (status === "Running" || status === "Pending")
  ) {
    supportingText = t("agentic.common.stagePosition", {
      position: current.position,
      total: current.total,
      stage: current.stageRun.name,
    });
  }
  return <RunStatus status={run.status} supportingText={supportingText} />;
};

/**
 * Two modes, set by `filterCategories`. The list (`/plan-runs`) passes it and
 * gets the toolbar, URL state and top pagination. A detail tab (a plan's or
 * an application's runs) leaves it out and its view stays in the table's own
 * state. `isLoading` and `fetchError` render the spinner and error rows in
 * either mode (a plan's Runs tab passes them with no runs); with runs, a
 * failed refresh keeps them under an alert above the table. `emptyState`
 * renders inside the table, so a tab with nothing to list shows its own
 * empty section instead, because a section with nothing to list has no
 * table header.
 */
export interface PlanRunsTableProps {
  runs: PlanRun[];
  /** A spinner row while the runs load. */
  isLoading?: boolean;
  /**
   * The error row when the runs failed to load, or with `runs` (a failed
   * refresh) the alert that they could not be refreshed.
   */
  fetchError?: unknown;
  /** Reads the runs again (the error row's or the alert's Try again). */
  onRetry?: () => void;
  /** False on a migration plan's Runs tab, where the page names the plan. */
  showPlan?: boolean;
  /**
   * The `/plan-runs` toolbar: these filters, URL state and top pagination.
   * Without it (detail tabs) the rows are the caller's, and pagination shows
   * only above 10 rows.
   */
  filterCategories?: FilterCategory<PlanRun, string>[];
  /** List mode only: shown when there are no runs at all; it says where runs come from. */
  emptyState?: React.ReactNode;
  /** Builds a link with the caller's breadcrumb trail. */
  linkTo: (pathname: string, search?: string) => LinkTarget;
  /** The application whose page shows the table: its name is text, not a link to the same page. */
  currentApplicationId?: number;
}

/**
 * The one plan runs table: Run · Migration plan ·
 * Status (with the active stage) · Applications · Started · Duration. Used on
 * `/plan-runs`, a migration plan's Runs tab and an application's Plan runs
 * tab. Run names are rendered verbatim: they are opaque.
 */
export const PlanRunsTable: React.FC<PlanRunsTableProps> = ({
  runs,
  isLoading = false,
  fetchError,
  onRetry,
  showPlan = true,
  filterCategories,
  emptyState,
  linkTo,
  currentApplicationId,
}) => {
  const { t } = useTranslation();
  const hasToolbar = filterCategories != null;
  const columnNames = {
    name: t("agentic.planRunsTable.run"),
    plan: t("agentic.entity.migrationPlan"),
    status: t("terms.status"),
    applications: t("terms.applications"),
    started: t("terms.started"),
    duration: t("agentic.planRunsTable.duration"),
  };

  const tableControls = useLocalTableControls({
    // Only the list keeps its view in the URL; a tab's table is its own.
    persistTo: hasToolbar ? "urlParams" : "state",
    persistenceKeyPrefix: hasToolbar ? planRunsPersistenceKeyPrefix : undefined,
    tableName: "plan-runs-table",
    idProperty: "id",
    dataNameProperty: "name",
    items: runs,
    // `plan` stays a column key in both modes (the table controls type every
    // key as present); without it the rendered count leaves it out.
    columnNames,
    forceNumRenderedColumns:
      Object.keys(columnNames).length - (showPlan ? 0 : 1),
    isFilterEnabled: true,
    filterCategories: filterCategories ?? [],
    isSortEnabled: true,
    sortableColumns: ["name", "plan", "status", "started"],
    initialSort: { columnKey: "started", direction: "desc" },
    getSortValues: (run) => ({
      name: run.name,
      plan: run.planName,
      status: run.status,
      started: startedSortValue(run.status, run.startedAt),
    }),
    isPaginationEnabled: true,
    initialItemsPerPage: 10,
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

  const showPagination = hasToolbar || runs.length > 10;
  // Runs read before stay listed through a failed refresh.
  const isStale = fetchError != null && runs.length > 0;

  return (
    <>
      {isStale && (
        <AgenticFetchAlert
          className={spacing.mbMd}
          title={t("agentic.fetchError.staleTitle")}
          error={fetchError}
          onRetry={onRetry}
        />
      )}
      {hasToolbar && (
        <Toolbar {...toolbarProps}>
          <ToolbarContent>
            <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
            <ToolbarItem {...paginationToolbarItemProps}>
              <SimplePagination
                idPrefix="plan-runs-table"
                isTop
                paginationProps={paginationProps}
              />
            </ToolbarItem>
          </ToolbarContent>
        </Toolbar>
      )}
      <Table {...tableProps} aria-label={t("agentic.planRunsTable.label")}>
        <Thead>
          <Tr>
            <TableHeaderContentWithControls {...tableControls}>
              <Th {...getThProps({ columnKey: "name" })} />
              {showPlan && (
                <Th {...getThProps({ columnKey: "plan" })} modifier="wrap" />
              )}
              {/* Not fitContent: the cell's second line ("Approval needed:
                  ...") must wrap so the run name keeps its room; nowrap keeps
                  the header whole when every status is short. */}
              <Th {...getThProps({ columnKey: "status" })} modifier="nowrap" />
              <Th {...getThProps({ columnKey: "applications" })} />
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
          isLoading={isLoading}
          isError={fetchError != null && !isStale}
          errorEmptyState={
            <AgenticFetchError error={fetchError} onRetry={onRetry} />
          }
          isNoData={currentPageItems.length === 0}
          noDataEmptyState={
            runs.length > 0 ? (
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
          {currentPageItems.map((run, rowIndex) => (
            <Tbody key={run.id}>
              <Tr {...getTrProps({ item: run })}>
                <TableRowContentWithControls
                  {...tableControls}
                  item={run}
                  rowIndex={rowIndex}
                >
                  <Td {...getTdProps({ columnKey: "name" })}>
                    <Link
                      {...linkTo(
                        generatePath(DevPaths.planRunDetails, {
                          runId: run.id,
                        })
                      )}
                    >
                      {run.name}
                    </Link>
                  </Td>
                  {showPlan && (
                    <Td {...getTdProps({ columnKey: "plan" })}>
                      <Link
                        {...linkTo(
                          generatePath(DevPaths.migrationPlanDetails, {
                            planId: run.planId,
                          })
                        )}
                      >
                        {run.planName}
                      </Link>
                    </Td>
                  )}
                  <Td {...getTdProps({ columnKey: "status" })}>
                    <PlanRunStatus run={run} />
                  </Td>
                  <Td {...getTdProps({ columnKey: "applications" })}>
                    {run.applications.length === 1 &&
                    run.applications[0].id === currentApplicationId ? (
                      run.applications[0].name
                    ) : run.applications.length === 1 ? (
                      <Link
                        {...linkTo(
                          generatePath(DevPaths.applicationDetails, {
                            applicationId: String(run.applications[0].id),
                          })
                        )}
                      >
                        {run.applications[0].name}
                      </Link>
                    ) : run.applications.length > 1 ? (
                      // "{n} applications" opens the run, whose page
                      // lists them.
                      <CountLink
                        to={linkTo(
                          generatePath(DevPaths.planRunDetails, {
                            runId: run.id,
                          })
                        )}
                      >
                        {t("agentic.planRunsTable.applicationCount", {
                          count: run.applications.length,
                        })}
                      </CountLink>
                    ) : (
                      <EmptyTextMessage message={t("terms.none")} />
                    )}
                  </Td>
                  <Td
                    modifier="nowrap"
                    {...getTdProps({ columnKey: "started" })}
                  >
                    {run.status === "Pending" ? (
                      <EmptyTextMessage message={t("terms.notStarted")} />
                    ) : (
                      formatTableDate(new Date(run.startedAt))
                    )}
                  </Td>
                  <Td
                    modifier="nowrap"
                    {...getTdProps({ columnKey: "duration" })}
                  >
                    <DurationValue
                      seconds={planRunDurationSeconds(run)}
                      phase={run.status}
                    />
                  </Td>
                </TableRowContentWithControls>
              </Tr>
            </Tbody>
          ))}
        </ConditionalTableBody>
      </Table>
      {showPagination && (
        <SimplePagination
          idPrefix="plan-runs-table"
          isTop={false}
          paginationProps={paginationProps}
        />
      )}
    </>
  );
};
