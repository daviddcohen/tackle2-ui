import * as React from "react";

/** The user moving on: any of these cancels a scroll still pending. */
const USER_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"];

/**
 * Brings a section the user just expanded to the top of its scroll
 * container, once its content is there. Call `requestScroll` from the
 * toggle; the section scrolls when `isExpanded`, and again when `isLoading`
 * turns false (a loading table may leave the body too short to bring it all
 * the way), unless the user scrolled, touched, typed or clicked meanwhile.
 * Focus does not move. Put `ref` on the section.
 */
export const useScrollIntoViewWhenExpanded = <T extends HTMLElement>(
  isExpanded: boolean,
  isLoading: boolean
) => {
  const ref = React.useRef<T>(null);
  const isPending = React.useRef(false);

  React.useEffect(() => {
    if (!isExpanded || !isPending.current) return;
    if (!isLoading) isPending.current = false;
    const reducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    ref.current?.scrollIntoView?.({
      block: "start",
      behavior: reducedMotion ? "auto" : "smooth",
    });
    if (!isPending.current) return;
    const cancel = () => {
      isPending.current = false;
    };
    USER_EVENTS.forEach((event) =>
      document.addEventListener(event, cancel, { capture: true, passive: true })
    );
    return () =>
      USER_EVENTS.forEach((event) =>
        document.removeEventListener(event, cancel, { capture: true })
      );
  }, [isExpanded, isLoading]);

  /** Whether the next expand scrolls (false when the section only asks for a choice above it). */
  const requestScroll = React.useCallback((shouldScroll: boolean) => {
    isPending.current = shouldScroll;
  }, []);

  return { ref, requestScroll };
};
