import * as React from "react";

/** Inside a menu or a dialog: not where focus returns to. */
const isTransient = (element: Element) =>
  element === document.body ||
  element.closest('[role="menu"], [role="dialog"]') != null;

/**
 * Puts focus back where it was before the Manage skills modal opened.
 *
 * PatternFly's modal returns focus to the element that had it when the modal
 * mounted. That covers a button opener, but a kebab item opens the modal
 * after its menu closed and the toggle was blurred
 * (`openModalAfterMenuClose`), so the modal would return focus to the page
 * body. This hook remembers the last focus outside a menu or dialog, which
 * is the kebab toggle, and puts it back on close. When that element is gone
 * (an empty state turned into a table after a save), focus moves to the
 * element with `fallbackId`, the Manage skills button of the target's group.
 */
export const useManageSkillsReturnFocus = (
  isOpen: boolean,
  fallbackId: string | null
) => {
  const lastFocused = React.useRef<HTMLElement | null>(null);
  const returnTo = React.useRef<HTMLElement | null>(null);
  // The last target's fallback, kept after close.
  const [lastFallbackId, setLastFallbackId] = React.useState<string | null>(
    null
  );
  if (fallbackId != null && fallbackId !== lastFallbackId)
    setLastFallbackId(fallbackId);

  React.useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && !isTransient(event.target))
        lastFocused.current = event.target;
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  const wasOpen = React.useRef(isOpen);
  React.useEffect(() => {
    let frame: number | undefined;
    if (isOpen && !wasOpen.current) {
      const active = document.activeElement;
      returnTo.current =
        active instanceof HTMLElement && !isTransient(active)
          ? active
          : lastFocused.current;
    } else if (!isOpen && wasOpen.current) {
      const element = returnTo.current;
      returnTo.current = null;
      // After the next render, when a table may have replaced the trigger.
      frame = window.requestAnimationFrame(() => {
        const destination = element?.isConnected
          ? element
          : lastFallbackId != null
            ? document.getElementById(lastFallbackId)
            : null;
        destination?.focus();
      });
    }
    wasOpen.current = isOpen;
    return () => {
      if (frame != null) window.cancelAnimationFrame(frame);
    };
  }, [isOpen, lastFallbackId]);
};
