import * as React from "react";

import {
  LogAnchor,
  LogScrollEvent,
  firstVisibleRow,
  followActionOnScroll,
  followScrollRow,
  readerAnchor,
} from "./agent-run-logs-helpers";
import { nameLogScroller, renderedLogRows } from "./log-viewer-dom";

/** The list of react-window, which LogViewer gives to its ref. */
interface LogList {
  scrollToItem: (index: number, align?: string) => void;
}

interface LogFollowOptions {
  lineCount: number;
  logHeight?: number;
  regionRef: React.RefObject<HTMLElement>;
  logLabel: string;
}

/**
 * Follows the end of a live log, and keeps the reader's place when they scroll
 * up. LogViewer builds its list again at the top on mount, on a resize and when
 * wrapping changes, so the view then goes back to where it was.
 */
export const useLogFollow = ({
  lineCount,
  logHeight,
  regionRef,
  logLabel,
}: LogFollowOptions) => {
  const [isFollowing, setIsFollowing] = React.useState(true);
  const listRef = React.useRef<LogList | null>(null);
  const anchorRef = React.useRef<LogAnchor>();

  // The effect below runs on a timer and needs the state of that moment.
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

  /** Call this before wrapping changes. */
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

  const onScroll = (event: LogScrollEvent) => {
    const action = followActionOnScroll(event, isFollowing);
    if (event.scrollOffsetToBottom < 0) {
      window.clearTimeout(newListTimer.current);
      newListTimer.current = window.setTimeout(() => {
        nameLogScroller(regionRef.current, logLabel);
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
