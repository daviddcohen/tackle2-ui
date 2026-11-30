import * as React from "react";
import type { ActionsColumnProps } from "@patternfly/react-table";

/**
 * Spread into a table row's `ActionsColumn` (a row kebab).
 *
 * With `shouldFocusToggleOnSelect`, PatternFly's Dropdown puts focus back on
 * its toggle when an item is chosen, before the item's action runs;
 * `ActionsColumn` passes it on from `rowData.actionProps`. A modal the item
 * opens then opens over the toggle, and focus goes back to the toggle when
 * it closes. An item that only changes the row leaves focus on the toggle
 * instead of the page body. A Dropdown that renders its own toggle sets
 * `shouldFocusToggleOnSelect` itself. A caller that passes its own `rowData`
 * replaces this one: put `shouldFocusToggleOnSelect` in its `actionProps`.
 */
export const rowActionsFocusProps: Pick<ActionsColumnProps, "rowData"> = {
  rowData: { actionProps: { shouldFocusToggleOnSelect: true } },
};

const MENU_TOGGLE = '[aria-haspopup="menu"]';

/** How long focus is held on the opener; a refetch takes far less. */
const HOLD_FOCUS_MS = 10_000;

type Find = () => HTMLElement | null;

/**
 * Finds `element` again after a re-render replaced it: by its own id, or,
 * for a menu toggle, as the same menu toggle inside its nearest ancestor
 * with an id. Every table-controls row has an id, so a row kebab is found
 * again when the table re-renders its rows.
 */
const finder = (element: HTMLElement): Find => {
  if (element.id !== "") {
    const { id } = element;
    return () => document.getElementById(id);
  }
  const scope = element.matches(MENU_TOGGLE) ? element.closest("[id]") : null;
  if (scope == null) return () => null;
  const { id } = scope;
  const index = Array.from(scope.querySelectorAll(MENU_TOGGLE)).indexOf(
    element
  );
  return () =>
    document.getElementById(id)?.querySelectorAll<HTMLElement>(MENU_TOGGLE)[
      index
    ] ?? null;
};

/**
 * Keeps focus on the opener while the page re-renders: focuses `initial`
 * (or, when it is not in the page, what `find` returns once it is), and
 * again whenever a re-render removes the focused element (focus then falls
 * to the page body) and its replacement appears. Stops once the user
 * focuses something else or presses a pointer, and at the first change to
 * the page after `HOLD_FOCUS_MS`, so a later refetch leaves focus alone.
 * Returns how to stop.
 */
const holdFocus = (find: Find, initial: HTMLElement): (() => void) => {
  const deadline = Date.now() + HOLD_FOCUS_MS;
  let held: HTMLElement | null = null;
  let isFocusing = false;
  const focus = (element: HTMLElement) => {
    held = element;
    isFocusing = true;
    element.focus();
    isFocusing = false;
  };
  const onMutation = () => {
    if (Date.now() > deadline) {
      stop();
      return;
    }
    if (held?.isConnected) return;
    const active = document.activeElement;
    if (held != null && active != null && active !== document.body) {
      stop();
      return;
    }
    const element = find();
    if (element != null) focus(element);
  };
  const onFocusIn = () => {
    if (!isFocusing) stop();
  };
  const observer = new MutationObserver(onMutation);
  const stop = () => {
    observer.disconnect();
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("pointerdown", stop, true);
  };
  observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("pointerdown", stop, true);
  if (initial.isConnected) {
    focus(initial);
  } else {
    onMutation();
  }
  return stop;
};

interface Opener {
  element: HTMLElement;
  find: Find;
}

export interface ReturnFocus {
  /**
   * Remembers the focused element as the modal's opener. Call as the modal
   * opens, while the opener still has focus: from the button or menu item's
   * handler (with the menu's toggle focused, see `rowActionsFocusProps`).
   */
  capture: () => void;
  /**
   * Focuses the opener once the modal has closed, then forgets it. When a
   * re-render replaced the opener, focuses its replacement; when the opener
   * is not in the page (its table shows its loading state), focuses it once
   * it is back. A refetch that starts after the close (its table shows the
   * loading state only then) moves focus to the replacement too, until the
   * user moves focus, for up to 10 seconds.
   *
   * With `fallbackId`, the element with that id takes focus whenever the
   * opener is not in the page, instead of focus waiting for it: for a page
   * whose rows stay in place while it refetches, where a missing opener
   * means its row is gone (deleted, here or elsewhere).
   */
  restore: (fallbackId?: string) => void;
  /** Forgets the opener, for a close that sends focus elsewhere. */
  forget: () => void;
}

/**
 * Where focus goes back to when a modal closes: the element that opened it.
 * PatternFly's Modal returns focus to the element that had focus when it
 * opened, but a list that refetches after a Save shows its loading state in
 * place of its rows, so the row kebab toggle the modal would return to is
 * gone; this focuses the row's new toggle once the rows are back.
 * `useModalReturnFocus` (in `FormModal`) and `useDeleteWithConfirm` use it.
 */
export const useReturnFocus = (): ReturnFocus => {
  const opener = React.useRef<Opener | null>(null);
  const stopWaiting = React.useRef<(() => void) | null>(null);

  const cancelWait = React.useCallback(() => {
    stopWaiting.current?.();
    stopWaiting.current = null;
  }, []);
  React.useEffect(() => cancelWait, [cancelWait]);

  const capture = React.useCallback(() => {
    cancelWait();
    const element = document.activeElement;
    opener.current =
      element instanceof HTMLElement && element !== document.body
        ? { element, find: finder(element) }
        : null;
  }, [cancelWait]);

  const forget = React.useCallback(() => {
    cancelWait();
    opener.current = null;
  }, [cancelWait]);

  const restore = React.useCallback(
    (fallbackId?: string) => {
      cancelWait();
      const current = opener.current;
      opener.current = null;
      if (current == null) return;
      const find: Find =
        fallbackId == null
          ? current.find
          : () => current.find() ?? document.getElementById(fallbackId);
      stopWaiting.current = holdFocus(find, current.element);
    },
    [cancelWait]
  );

  return React.useMemo(
    () => ({ capture, restore, forget }),
    [capture, restore, forget]
  );
};

/**
 * For a component that renders a modal: returns focus to the element that
 * opened the modal once it closes (see `useReturnFocus`). It remembers the
 * focused element as `isOpen` turns true, before the modal's focus trap
 * moves focus into it, and restores it as `isOpen` turns false, after the
 * trap released focus (the trap is a child, so its effects run first).
 *
 * `fallbackId` names the element that takes focus when the opener is gone
 * (see `restore`). The last one given is kept, so a caller can derive it
 * from what the modal edits, which is gone once it closed.
 */
export const useModalReturnFocus = (
  isOpen: boolean,
  fallbackId?: string | null
) => {
  const returnFocus = useReturnFocus();
  const [lastFallbackId, setLastFallbackId] = React.useState(fallbackId);
  if (fallbackId != null && fallbackId !== lastFallbackId) {
    setLastFallbackId(fallbackId);
  }
  React.useLayoutEffect(() => {
    if (isOpen) returnFocus.capture();
  }, [isOpen, returnFocus]);
  React.useEffect(() => {
    // Without an opener (none captured, or already restored), a no-op.
    if (!isOpen) returnFocus.restore(lastFallbackId ?? undefined);
  }, [isOpen, lastFallbackId, returnFocus]);
};
