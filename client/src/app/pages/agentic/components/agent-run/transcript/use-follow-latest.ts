import * as React from "react";

/** How near the end, in pixels, a scroll down must come to follow again. */
const AT_LATEST_PX = 40;

const isAtLatest = (box: HTMLElement, within = AT_LATEST_PX) =>
  box.scrollHeight - box.scrollTop - box.clientHeight <= within;

const UP_KEYS = new Set(["ArrowUp", "PageUp", "Home"]);

/**
 * Keeps a transcript at its latest entry while it grows, until the reader
 * scrolls up. Reaching the bottom again, or `resumeFollowing`, follows again.
 *
 * The wheel, touch and key handlers let go before the box has scrolled, so that
 * a new entry cannot pull the reader back.
 *
 * `enableSmartScroll` of MessageBox does not do this: it does not notice
 * entries that grow inside a box of fixed height.
 */
export const useFollowLatest = (isFollowing: boolean) => {
  // The state runs the effect for a new element. The ref lets it scroll that
  // element.
  const [box, setBox] = React.useState<HTMLElement | null>(null);
  const boxRef = React.useRef<HTMLElement | null>(null);
  const followingRef = React.useRef(true);

  React.useEffect(() => {
    const element = boxRef.current;
    if (element == null || !isFollowing) return;
    let lastTop = element.scrollTop;
    let lastTouchY: number | undefined;
    const letGo = () => {
      followingRef.current = false;
    };
    const toLatest = () => {
      if (!followingRef.current) return;
      element.scrollTop = element.scrollHeight;
      lastTop = element.scrollTop;
    };
    const onScroll = () => {
      const { scrollTop } = element;
      if (scrollTop > lastTop) {
        if (isAtLatest(element)) followingRef.current = true;
        // The browser also scrolls up when an entry closes and the content gets
        // shorter. The view is then still at the bottom, so it keeps following.
      } else if (scrollTop < lastTop && !isAtLatest(element, 2)) letGo();
      lastTop = scrollTop;
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) letGo();
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;
      // A finger that moves down scrolls the content up.
      if (y != null && lastTouchY != null && y > lastTouchY) letGo();
      lastTouchY = y;
    };
    const onTouchEnd = () => {
      lastTouchY = undefined;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      // A key pressed in a tool output scrolls that output and not the
      // transcript.
      const target = event.target as Element | null;
      if (target?.closest('[tabindex="0"]') !== element) return;
      if (UP_KEYS.has(event.key)) letGo();
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    element.addEventListener("wheel", onWheel, { passive: true });
    element.addEventListener("touchmove", onTouchMove, { passive: true });
    element.addEventListener("touchend", onTouchEnd, { passive: true });
    element.addEventListener("keydown", onKeyDown);
    const observer = new MutationObserver(toLatest);
    observer.observe(element, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    toLatest();
    return () => {
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchmove", onTouchMove);
      element.removeEventListener("touchend", onTouchEnd);
      element.removeEventListener("keydown", onKeyDown);
      observer.disconnect();
    };
  }, [box, isFollowing]);

  // MessageBox keeps the first handler it gets, so this must stay valid.
  const resumeFollowing = React.useCallback(() => {
    followingRef.current = true;
  }, []);

  // React also calls a ref with null, and again with the same element.
  const ref = React.useCallback((element: HTMLElement | null) => {
    if (element == null) return;
    boxRef.current = element;
    setBox(element);
  }, []);

  return { ref, resumeFollowing };
};
