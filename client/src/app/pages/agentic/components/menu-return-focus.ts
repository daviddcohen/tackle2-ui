import type { ActionsColumnProps } from "@patternfly/react-table";

/**
 * Returns focus to the kebab toggle before the item's action runs, so that a
 * modal opened by the item returns focus there. A caller with its own
 * `rowData` sets `shouldFocusToggleOnSelect` in its `actionProps`.
 */
export const rowActionsFocusProps: Pick<ActionsColumnProps, "rowData"> = {
  rowData: { actionProps: { shouldFocusToggleOnSelect: true } },
};
