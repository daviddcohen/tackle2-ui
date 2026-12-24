import { IToolbarBulkSelectorProps } from "@app/components/ToolbarBulkSelector";
import { useSelectionState } from "@app/hooks/useSelectionState/useSelectionState";

import { BULK_TOGGLE_ID, inRunDialog } from "./run-dialog-elements";
import { RunRow, isHeldBack, takesPlan } from "./run-rows";

const idsOf = (rows: readonly RunRow[]) => rows.map(({ id }) => id);

/**
 * The rows a bulk selection ticks. Where ticks choose who gets a plan, the rows
 * held back on open are left out unless they are all that shows, so a plan for
 * all does not start them too.
 */
const bulkRows = (rows: readonly RunRow[], picksPlans: boolean) => {
  const tickable = rows.filter(takesPlan);
  const notHeldBack = tickable.filter((row) => !isHeldBack(row));
  return picksPlans && notHeldBack.length > 0 ? notHeldBack : tickable;
};

/**
 * The ticks of the Run migration plan wizard's table: which applications run
 * or, where each has its own plan (`picksPlans`), which ones the plan picked
 * next is for.
 */
export const useRunSelection = ({
  rows,
  filteredRows,
  pageRows,
  isFiltered,
  picksPlans,
}: {
  rows: readonly RunRow[];
  filteredRows: readonly RunRow[];
  pageRows: readonly RunRow[];
  isFiltered: boolean;
  picksPlans: boolean;
}) => {
  // Over every row: a row the branch blocks keeps its tick, unshown and
  // not run, and shows it again once the branch no longer blocks it.
  const { isItemSelected, selectItems, selectOnly } = useSelectionState<number>(
    { items: idsOf(rows) }
  );
  const isTicked = (row: RunRow) => takesPlan(row) && isItemSelected(row.id);
  const tickedRows = rows.filter(isTicked);
  const actedOnRows = picksPlans ? filteredRows.filter(isTicked) : tickedRows;

  const all = bulkRows(rows, picksPlans);
  const filtered = bulkRows(filteredRows, picksPlans);
  const page = bulkRows(pageRows, picksPlans);
  const shown = isFiltered ? filtered : all;
  const toolbarBulkSelectorProps: IToolbarBulkSelectorProps = {
    toggleId: BULK_TOGGLE_ID,
    popperProps: { appendTo: inRunDialog },
    areAllSelected: shown.length > 0 && shown.every(isTicked),
    itemCounts: {
      selected: actedOnRows.length,
      page: page.length,
      filtered: filtered.length,
      totalItems: all.length,
    },
    onSelectNone: () => selectOnly([]),
    // These add: the ticks of other pages, and one hidden while its row is
    // blocked, stay.
    onSelectCurrentPage: () => selectItems(idsOf(page), true),
    // One select-all, never wider than what the table shows: with a filter
    // on, "Select all" would tick rows the filter left out.
    ...(isFiltered
      ? { onSelectAllFiltered: () => selectItems(idsOf(filtered), true) }
      : { onSelectAll: () => selectItems(idsOf(all), true) }),
  };

  return {
    tickedRows,
    /** The ticked rows a plan picked next is for: those the filters show. */
    actedOnRows,
    canTick: all.length > 0,
    tickOnly: selectOnly,
    /** Whether a row has a tick, one hidden while it is blocked included. */
    keepsTick: ({ id }: RunRow) => isItemSelected(id),
    toolbarBulkSelectorProps,
    getRowCheckboxProps: (row: RunRow) => ({
      onChange: (_event: unknown, isSelecting: boolean) =>
        selectItems([row.id], isSelecting),
      isChecked: isTicked(row),
      isDisabled: !takesPlan(row),
    }),
  };
};
