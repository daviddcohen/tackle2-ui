import * as React from "react";

import {
  LogAnchor,
  LogScrollEvent,
  firstVisibleRow,
  followActionOnScroll,
  followScrollRow,
  readerAnchor,
} from "./agent-run-logs-helpers";
import { makeLogKeyboardScrollable, renderedLogRows } from "./log-viewer-dom";

/** react-window's list, which `LogViewer` forwards its ref to. */
export interface LogList {
  scrollToItem: (index: number, align?: string) => void;
}

export interface LogFollowOptions {
  lineCount: number;
  /** Height of the log in pixels; a new one keeps the end in view. */
  logHeight?: number;
  /** The log region around the log viewer. */
  regionRef: React.RefObject<HTMLElement>;
  /** Accessible name of the log, for its keyboard focusable scroller. */
  logLabel: string;
}

/**
 * Following the end of a live log, and keeping the reader's place.
 *
 * While following, `scrollToRow` is the last line, so each update shows
 * the newest. Scrolling up pauses (`onScroll`); `setIsFollowing(true)`
 * resumes. `LogViewer` rebuilds its list at the top on mount, on window
 * resize and when wrapping changes: once the new list has rendered (a 0 ms
 * timer), its scroller is made keyboard focusable, and the view goes back
 * to the end, or to the place `keepPlace` noted before the rebuild. A new
 * height keeps the scroll offset, so a following log goes back to its end
 * then too. Timers are cancelled on unmount.
 */
export const useLogFollow = ({
  lineCount,
  logHeight,
  regionRef,
  logLabel,
}: LogFollowOptions) => {
  const [isFollowing, setIsFollowing] = React.useState(true);
  const listRef = React.useRef<LogList | null>(null);
  // Where to put the reader back once the list is rebuilt.
  const anchorRef = React.useRef<LogAnchor>();

  // The height effect runs on a timer: it reads the state of that moment.
  const followRef = React.useRef({ isFollowing, lineCount });
  React.useLayoutEffect(() => {
    followRef.current = { isFollowing, lineCount };
  });
  React.useEffect(() => {
    if (logHeight == null) return;
    const timer = window.setTimeout(() => {
      const { isFollowing: follows, lineCount: count } = followRef.current;
      if (follows && count > 0) listRef.current?.scrollToItem(count - 1, "end");
    });
    return () => window.clearTimeout(timer);
  }, [logHeight]);

  const newListTimer = React.useRef<number>();
  React.useEffect(() => () => window.clearTimeout(newListTimer.current), []);

  /** Notes the reader's place before a rebuild (wrapping lines). */
  const keepPlace = (matchRow?: number) => {
    const rendered = renderedLogRows(regionRef.current);
    anchorRef.current = readerAnchor({
      isFollowing,
      matchRow,
      topRow:
        rendered != null
          ? firstVisibleRow(rendered.rows, rendered.top)
          : undefined,
    });
  };

  // react-window calls the latest `onScroll`, so it sees the current state.
  const onScroll = (event: LogScrollEvent) => {
    const action = followActionOnScroll(event, isFollowing);
    if (event.scrollOffsetToBottom < 0) {
      window.clearTimeout(newListTimer.current);
      newListTimer.current = window.setTimeout(() => {
        makeLogKeyboardScrollable(regionRef.current, logLabel);
        const anchor = anchorRef.current;
        anchorRef.current = undefined;
        if (action === "scrollToEnd" && lineCount > 0) {
          listRef.current?.scrollToItem(lineCount - 1, "end");
        } else if (anchor != null) {
          listRef.current?.scrollToItem(anchor.row, anchor.align);
        }
      });
    } else if (action === "pause") {
      setIsFollowing(false);
    }
  };

  return {
    isFollowing,
    setIsFollowing,
    listRef,
    onScroll,
    keepPlace,
    scrollToRow: followScrollRow(isFollowing, lineCount),
  };
};
