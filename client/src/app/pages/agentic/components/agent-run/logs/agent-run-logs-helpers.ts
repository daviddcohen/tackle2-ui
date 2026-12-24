import { ANSI } from "../strip-ansi";

/** The container that runs the agent. The view opens on it. */
export const MAIN_CONTAINER = "agent";

/** Not a valid container name, so it cannot collide with one. */
export const ALL_CONTAINERS = "*";

export type LogContainerChoice = string;

/** The agent's container, or else the last one that started. */
export const mainContainer = (containers: readonly string[]): string =>
  containers.includes(MAIN_CONTAINER) || containers.length === 0
    ? MAIN_CONTAINER
    : containers[containers.length - 1];

/**
 * The container to show before the user picks one. When the agent's log is
 * empty and an earlier container has lines, the pod stopped there, so that log
 * is shown.
 */
export const defaultLogContainer = (
  mainLog:
    | {
        lines: string[];
        complete: boolean;
        isLoading: boolean;
        error: unknown;
      }
    | undefined,
  containers: readonly string[]
): LogContainerChoice => {
  const main = mainContainer(containers);
  const earlier = containers.find((container) => container !== main);
  return mainLog != null &&
    earlier != null &&
    !mainLog.isLoading &&
    mainLog.error == null &&
    mainLog.complete &&
    mainLog.lines.length === 0
    ? earlier
    : main;
};

/**
 * Marks each line of the merged log with its container, as `kubectl logs
 * --prefix` does. The containers run one after the other, so their logs
 * are in time order too.
 */
export const prefixLine = (container: string, line: string) =>
  `[${container}] ${line}`;

export const logFileText = (lines: string[]) =>
  lines.length === 0 ? "" : `${lines.join("\n")}\n`;

export const logFileName = (agentRunName: string, choice: LogContainerChoice) =>
  `${agentRunName}-${choice === ALL_CONTAINERS ? "all-containers" : choice}.log`;

/** The scroll event of LogViewer. */
export interface LogScrollEvent {
  scrollDirection: "forward" | "backward";
  scrollOffset: number;
  /** -1 for a new list that has not scrolled yet. */
  scrollOffsetToBottom: number;
  /** False when the user scrolled. */
  scrollUpdateWasRequested: boolean;
}

/**
 * The view counts as at the end within this distance, which covers the padding
 * below the last line.
 */
const FOLLOW_SLACK_PX = 32;

/**
 * What a scroll event means for following the log. LogViewer builds its list
 * again on mount, on a resize and when wrapping changes, and a new list starts
 * at the top, so a following view has to go back to the end. Scrolling up
 * pauses.
 */
export const followActionOnScroll = (
  event: LogScrollEvent,
  isFollowing: boolean
): "scrollToEnd" | "pause" | "none" => {
  if (event.scrollOffsetToBottom < 0) {
    return isFollowing ? "scrollToEnd" : "none";
  }
  if (
    isFollowing &&
    !event.scrollUpdateWasRequested &&
    event.scrollDirection === "backward" &&
    event.scrollOffsetToBottom > FOLLOW_SLACK_PX
  ) {
    return "pause";
  }
  return "none";
};

/** The row that LogViewer keeps in view, or none while paused. */
export const followScrollRow = (isFollowing: boolean, lineCount: number) =>
  isFollowing && lineCount > 0 ? lineCount - 1 : undefined;

/** The row to return to after LogViewer builds its list again. */
export interface LogAnchor {
  row: number;
  /** "center" for a search match, as the search puts it there. */
  align: "start" | "center";
}

/**
 * The first row that the reader can see, counted from 0. LogViewer numbers its
 * rows from 1.
 */
export const firstVisibleRow = (
  rows: { lineNumber: number; bottom: number }[],
  viewTop: number
): number | undefined => {
  const visible = rows
    .filter((row) => Number.isFinite(row.lineNumber) && row.bottom > viewTop)
    .map((row) => row.lineNumber);
  return visible.length > 0 ? Math.min(...visible) - 1 : undefined;
};

/**
 * Where the reader is before the list is built again, because LogViewer starts
 * the new one at the top (patternfly/react-log-viewer#6): the current search
 * match, or else the first visible row.
 */
export const readerAnchor = ({
  isFollowing,
  matchRow,
  topRow,
}: {
  isFollowing: boolean;
  matchRow?: number;
  topRow?: number;
}): LogAnchor | undefined => {
  if (isFollowing) return undefined;
  if (matchRow != null && matchRow >= 0) {
    return { row: matchRow, align: "center" };
  }
  if (topRow != null && topRow >= 0) return { row: topRow, align: "start" };
  return undefined;
};

const LOG_TAB_SIZE = 8;

/** One escape sequence, matched at a given index. */
const ANSI_AT = new RegExp(ANSI.source, "y");

/**
 * Expands tabs to the next tab stop. LogViewer gives every tab the same width,
 * so columns would not line up. Colors take no width, as in a terminal.
 */
const expandTabs = (line: string, tabSize = LOG_TAB_SIZE): string => {
  if (!line.includes("\t")) return line;
  let column = 0;
  let expanded = "";
  let index = 0;
  while (index < line.length) {
    ANSI_AT.lastIndex = index;
    const escape = ANSI_AT.exec(line);
    if (escape != null) {
      expanded += escape[0];
      index += escape[0].length;
      continue;
    }
    const char = String.fromCodePoint(line.codePointAt(index) ?? 0);
    index += char.length;
    if (char === "\t") {
      const spaces = tabSize - (column % tabSize);
      expanded += " ".repeat(spaces);
      column += spaces;
    } else {
      expanded += char;
      column += 1;
    }
  }
  return expanded;
};

/** The escape sequence of a color or a text style. */
// eslint-disable-next-line no-control-regex
const COLOR = /^\u001b\[[\d;]*m$/;

// eslint-disable-next-line no-control-regex
const STRAY_CONTROL = /\u001b(?!\[[\d;]*m)|\u009b/g;

/**
 * Removes every escape sequence but colors. LogViewer turns some into links
 * with any label, and an unfinished one can blank the lines after it.
 */
const keepColors = (line: string): string =>
  line
    .replace(ANSI, (sequence) => (COLOR.test(sequence) ? sequence : ""))
    .replace(STRAY_CONTROL, "");

/**
 * A log line as the view shows it. A carriage return becomes a space, because
 * the browser would break the line over the rows below.
 */
export const displayLogLine = (line: string): string =>
  expandTabs(keepColors(line).replace(/\r/g, " "));
