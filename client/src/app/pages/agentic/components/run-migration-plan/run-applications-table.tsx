import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Checkbox,
  Label,
  Popover,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
  Tooltip,
} from "@patternfly/react-core";
import tableStyles from "@patternfly/react-styles/css/components/Table/table";
import display from "@patternfly/react-styles/css/utilities/Display/display";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { FilterToolbar } from "@app/components/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
} from "@app/components/TableControls";
import { ToolbarBulkSelector } from "@app/components/ToolbarBulkSelector";

import { inRunDialog } from "./run-dialog-elements";
import { RowPlanSelect, TickedPlanSelect } from "./run-plan-selects";
import { RunRowStatus } from "./run-row-status";
import { RunRow, takesPlan } from "./run-rows";
import { RunMigrationPlanState } from "./use-run-migration-plan";

/**
 * A row's checkbox, with why it is disabled in a tooltip. `Td select` cannot
 * name it for its application, so it is a PatternFly Checkbox in a plain cell.
 */
const RowCheckbox: React.FC<{
  row: RunRow;
  checkboxProps: ReturnType<
    RunMigrationPlanState["selection"]["getRowCheckboxProps"]
  >;
}> = ({ row, checkboxProps }) => {
  const { t } = useTranslation();
  const ref = React.useRef<HTMLSpanElement>(null);
  const checkbox = (
    <Checkbox
      id={`run-migration-plan-select-${row.id}`}
      aria-label={t("agentic.execution.startDialog.selectApplication", {
        application: row.name,
      })}
      {...checkboxProps}
    />
  );
  if (!checkboxProps.isDisabled || row.reason == null) return checkbox;
  return (
    <>
      <span ref={ref}>{checkbox}</span>
      <Tooltip content={row.reason} triggerRef={ref} aria="none" />
    </>
  );
};

/**
 * The candidate applications of the Run migration plan wizard. Names are plain
 * text: a link would close the dialog and lose its choices.
 */
export const RunApplicationsTable: React.FC<{
  state: RunMigrationPlanState;
}> = ({ state }) => {
  const { t } = useTranslation();
  const {
    rows,
    tableControls,
    selection,
    pagePlan,
    choosesPlans,
    showsCheckboxes,
    showsArchetypes,
    showsMigrationPlan,
  } = state;
  // One application: its row is the whole choice, nothing to filter or
  // page. From a plan's page the filter it opens on can hide the others.
  const showsToolbar = pagePlan != null || rows.length > 1;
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
  const { toolbarBulkSelectorProps, getRowCheckboxProps } = selection;
  const pagination = (isTop: boolean) => (
    <SimplePagination
      idPrefix="run-migration-plan-applications"
      widgetId="run-migration-plan-applications-pagination"
      isTop={isTop}
      isCompact
      // Below md PatternFly's top pagination keeps only its count.
      className={isTop ? undefined : display.displayNoneOnMd}
      menuAppendTo={inRunDialog}
      paginationAriaLabel={t(
        isTop
          ? "agentic.common.paginationTop"
          : "agentic.common.paginationBottom",
        { name: t("terms.applications") }
      )}
      paginationProps={paginationProps}
    />
  );
  return (
    <>
      {/* No bottom padding from md: the table header's own padding keeps the
          gap, and ten rows fit at 1440x900 with the filter labels shown. */}
      {showsToolbar && (
        <Toolbar
          {...toolbarProps}
          hasNoPadding
          // Below md the toolbar wraps, its button right on the table.
          className={`${spacing.pbMd} ${spacing.pb_0OnMd}`}
          numberOfFiltersText={(count) =>
            t("agentic.common.filtersApplied", { count })
          }
        >
          <ToolbarContent>
            {showsCheckboxes && (
              <ToolbarBulkSelector {...toolbarBulkSelectorProps} />
            )}
            <FilterToolbar
              {...filterToolbarProps}
              popperProps={{ appendTo: inRunDialog }}
            />
            {choosesPlans && (
              <ToolbarItem>
                <TickedPlanSelect state={state} />
              </ToolbarItem>
            )}
            <ToolbarItem {...paginationToolbarItemProps}>
              {pagination(true)}
            </ToolbarItem>
          </ToolbarContent>
        </Toolbar>
      )}
      <Table {...tableProps} aria-label={t("terms.applications")}>
        <Thead>
          <Tr>
            {showsCheckboxes && <Th screenReaderText={t("terms.select")} />}
            <TableHeaderContentWithControls
              {...tableControls}
              numColumnsBeforeData={0}
            >
              <Th width={25} {...getThProps({ columnKey: "name" })} />
              {showsArchetypes && (
                <Th width={25} {...getThProps({ columnKey: "archetypes" })} />
              )}
              {showsMigrationPlan && (
                <Th
                  width={40}
                  {...getThProps({ columnKey: "migrationPlan" })}
                />
              )}
              {/* One line per row: a status never wraps. */}
              <Th
                modifier="fitContent"
                {...getThProps({ columnKey: "status" })}
              />
            </TableHeaderContentWithControls>
          </Tr>
        </Thead>
        <ConditionalTableBody
          isNoData={currentPageItems.length === 0}
          noDataEmptyState={
            rows.length > 0 ? (
              <NoDataEmptyState
                title={t("message.noResultsFoundTitle")}
                description={t("message.noResultsFoundBody")}
              />
            ) : (
              <NoDataEmptyState
                title={t("composed.noDataStateTitle", {
                  what: t("terms.applications").toLowerCase(),
                })}
              />
            )
          }
          numRenderedColumns={numRenderedColumns}
        >
          <Tbody>
            {currentPageItems.map((row) => {
              const isPlanChosenHere = choosesPlans && takesPlan(row);
              return (
                <Tr key={row.id} {...getTrProps({ item: row })}>
                  {showsCheckboxes && (
                    <Td className={tableStyles.tableCheck}>
                      <RowCheckbox
                        row={row}
                        checkboxProps={getRowCheckboxProps(row)}
                      />
                    </Td>
                  )}
                  <Td
                    modifier="breakWord"
                    {...getTdProps({ columnKey: "name" })}
                  >
                    {row.name}{" "}
                    {row.sharesRepository && (
                      <Popover
                        aria-label={t(
                          "agentic.execution.startDialog.sharedRepository"
                        )}
                        bodyContent={t(
                          "agentic.runWizard.sharedRepositoryTooltip"
                        )}
                        appendTo={inRunDialog}
                      >
                        {/* Clickable: a button, reached by keyboard. */}
                        <Label isCompact color="blue" onClick={() => {}}>
                          {t("agentic.execution.startDialog.sharedRepository")}
                        </Label>
                      </Popover>
                    )}
                  </Td>
                  {showsArchetypes && (
                    <Td {...getTdProps({ columnKey: "archetypes" })}>
                      {row.archetypes.length > 0 ? (
                        row.archetypes.map(({ name }) => name).join(", ")
                      ) : (
                        <EmptyTextMessage message={t("terms.none")} />
                      )}
                    </Td>
                  )}
                  {showsMigrationPlan && (
                    <Td
                      modifier="breakWord"
                      // PatternFly's action cell padding keeps the row of a
                      // menu as tall as a row of text.
                      hasAction={isPlanChosenHere}
                      {...getTdProps({ columnKey: "migrationPlan" })}
                    >
                      {isPlanChosenHere ? (
                        <RowPlanSelect row={row} state={state} />
                      ) : (
                        (row.plan?.name ?? (
                          <EmptyTextMessage message={t("terms.none")} />
                        ))
                      )}
                    </Td>
                  )}
                  <Td
                    modifier="nowrap"
                    {...getTdProps({ columnKey: "status" })}
                  >
                    <RunRowStatus row={row} isPlanPerRow={pagePlan == null} />
                  </Td>
                </Tr>
              );
            })}
          </Tbody>
        </ConditionalTableBody>
      </Table>
      {showsToolbar && pagination(false)}
    </>
  );
};
