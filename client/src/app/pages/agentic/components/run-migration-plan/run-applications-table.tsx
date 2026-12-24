import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Checkbox,
  Content,
  Flex,
  FlexItem,
  Label,
  Popover,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
  Tooltip,
  Truncate,
} from "@patternfly/react-core";
import tableStyles from "@patternfly/react-styles/css/components/Table/table";
import accessibility from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";
import display from "@patternfly/react-styles/css/utilities/Display/display";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { SimplePagination } from "@app/components/SimplePagination";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
} from "@app/components/TableControls";
import { ToolbarBulkSelector } from "@app/components/ToolbarBulkSelector";

import { CheckboxFilter } from "./checkbox-filter";
import { BULK_TOGGLE_ID, inRunDialog } from "./run-dialog-elements";
import { RowPlanSelect, TickedPlanSelect } from "./run-plan-selects";
import { RunRowLabel } from "./run-row-status";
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
    runningRows,
    tableControls,
    filterCategories,
    setFilterValues,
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
    filterState: { filterValues },
    propHelpers: {
      toolbarProps,
      paginationToolbarItemProps,
      paginationProps,
      tableProps,
      getThProps,
      getTrProps,
      getTdProps,
    },
  } = tableControls;
  const { toolbarBulkSelectorProps, getRowCheckboxProps } = selection;
  // A sticky toolbar has a shadow before anything scrolls, and ten rows fit on
  // a desktop.
  const isSticky = currentPageItems.length > 10;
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
      {showsToolbar && (
        <Toolbar
          {...toolbarProps}
          hasNoPadding={!isSticky}
          isSticky={isSticky}
          // Below md the toolbar wraps, its button right on the table. From md
          // the table header's own padding keeps the gap.
          className={
            isSticky ? undefined : `${spacing.pbMd} ${spacing.pb_0OnMd}`
          }
        >
          <ToolbarContent>
            {showsCheckboxes && (
              <ToolbarBulkSelector {...toolbarBulkSelectorProps} />
            )}
            {filterCategories.map(({ categoryKey, title, selectOptions }) => (
              <ToolbarItem key={categoryKey}>
                <CheckboxFilter
                  label={title}
                  options={selectOptions}
                  selected={filterValues[categoryKey] ?? []}
                  onChange={(values) =>
                    setFilterValues({ ...filterValues, [categoryKey]: values })
                  }
                />
              </ToolbarItem>
            ))}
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
      {/* The rows show it; a screen reader hears it after each choice. */}
      {showsToolbar && choosesPlans && (
        <Content
          component="p"
          aria-live="polite"
          className={accessibility.screenReader}
        >
          {t("agentic.runWizard.havePlan", {
            count: runningRows.length,
            total: rows.length,
          })}
        </Content>
      )}
      <Table {...tableProps} aria-label={t("terms.applications")}>
        <Thead>
          <Tr>
            {showsCheckboxes && <Th screenReaderText={t("terms.select")} />}
            <TableHeaderContentWithControls
              {...tableControls}
              numColumnsBeforeData={0}
            >
              <Th
                // Room for the labels beside the name.
                width={showsArchetypes ? 45 : 50}
                {...getThProps({ columnKey: "name" })}
              />
              {showsArchetypes && (
                <Th width={25} {...getThProps({ columnKey: "archetypes" })} />
              )}
              {showsMigrationPlan && (
                <Th {...getThProps({ columnKey: "migrationPlan" })} />
              )}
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
                actions={
                  <Button
                    variant="link"
                    onClick={() => {
                      setFilterValues({});
                      // The button goes away with the empty table.
                      document.getElementById(BULK_TOGGLE_ID)?.focus();
                    }}
                  >
                    {t("actions.clearAllFilters")}
                  </Button>
                }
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
                  <Td {...getTdProps({ columnKey: "name" })}>
                    <Flex
                      columnGap={{ default: "columnGapXs" }}
                      flexWrap={{ md: "nowrap" }}
                    >
                      <FlexItem>
                        {/* As wide as its item, a name counts as cut: it
                            would be a tab stop with a tooltip. */}
                        <Truncate className={spacing.mrXs} content={row.name} />
                      </FlexItem>
                      <RunRowLabel row={row} isPlanPerRow={pagePlan == null} />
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
                          {/* With onClick it is a button, which the keyboard reaches. */}
                          <Label isCompact color="blue" onClick={() => {}}>
                            {t(
                              "agentic.execution.startDialog.sharedRepository"
                            )}
                          </Label>
                        </Popover>
                      )}
                    </Flex>
                  </Td>
                  {showsArchetypes && (
                    <Td {...getTdProps({ columnKey: "archetypes" })}>
                      {row.archetypes.length > 0 ? (
                        <Truncate
                          content={row.archetypes
                            .map(({ name }) => name)
                            .join(", ")}
                        />
                      ) : (
                        <EmptyTextMessage message={t("terms.none")} />
                      )}
                    </Td>
                  )}
                  {showsMigrationPlan && (
                    <Td
                      // Keeps a menu with a long plan inside its column. The
                      // menu takes the focus, not the cell.
                      modifier="truncate"
                      tabIndex={-1}
                      // PatternFly's action cell padding keeps the row of a
                      // menu as tall as a row of text.
                      hasAction={isPlanChosenHere}
                      {...getTdProps({ columnKey: "migrationPlan" })}
                    >
                      {isPlanChosenHere ? (
                        <RowPlanSelect row={row} state={state} />
                      ) : row.plan != null ? (
                        <Truncate content={row.plan.name} />
                      ) : (
                        <EmptyTextMessage message={t("terms.none")} />
                      )}
                    </Td>
                  )}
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
