import * as React from "react";

import { openModalAfterMenuClose } from "@app/utils/utils";

/**
 * The modal a table row's kebab action opened, for one row's item, and the
 * focus return when it closes.
 *
 * The menu item that opened the modal is gone, and `openModalAfterMenuClose`
 * blurs the kebab before the modal opens, so the modal has nowhere to return
 * focus to. This hook puts focus back on the row's kebab
 * (`rowFocusSelector`) when the modal closes (Save, Cancel or Escape). After
 * a delete the row goes too, so `closeAfterDelete` sends focus to the
 * element with `fallbackId`, which is also where focus goes when the row
 * went while its modal was open (deleted elsewhere).
 */
export const useRowModal = <Action extends string, Item>(
  rowFocusSelector: (item: Item) => string,
  fallbackId: string
) => {
  const [rowModal, setRowModal] = React.useState<{
    action: Action;
    item: Item;
  } | null>(null);
  const focusOnClose = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (rowModal != null) return;
    const selector = focusOnClose.current;
    focusOnClose.current = null;
    if (selector == null) return;
    // After the modal's own focus handling, which returns to the body.
    const frame = window.requestAnimationFrame(() =>
      (
        document.querySelector<HTMLElement>(selector) ??
        document.getElementById(fallbackId)
      )?.focus()
    );
    return () => window.cancelAnimationFrame(frame);
  }, [rowModal, fallbackId]);

  const open = (action: Action, item: Item) =>
    openModalAfterMenuClose(() => {
      focusOnClose.current = rowFocusSelector(item);
      setRowModal({ action, item });
    });
  const close = () => setRowModal(null);
  /** Closes the modal of an item that is being deleted. */
  const closeAfterDelete = () => {
    focusOnClose.current = `#${fallbackId}`;
    setRowModal(null);
  };
  /** The item when the open modal is `action`'s, otherwise null. */
  const itemFor = (action: Action) =>
    rowModal?.action === action ? rowModal.item : null;
  return { itemFor, open, close, closeAfterDelete };
};
