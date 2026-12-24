/**
 * Reads the DOM of LogViewer, which has no API for the first visible line or
 * for the name of its scroll container. The class names come from its own style
 * module, so that a new version cannot break them unnoticed.
 */
import logViewerStyles from "@patternfly/react-log-viewer/dist/esm/LogViewer/css/log-viewer";

/** LogViewer sets the height of this element. */
export const LOG_VIEWER_BODY_CLASS = logViewerStyles.logViewerMain;

const scrollContainerOf = (root: Element | null) =>
  root?.querySelector<HTMLElement>(
    `.${logViewerStyles.logViewerScrollContainer}`
  ) ?? null;

/** A rendered row: its line number, counted from 1, and its bottom edge. */
export interface RenderedLogRow {
  lineNumber: number;
  bottom: number;
}

/** The rendered rows and the top edge of their scroll container. */
export const renderedLogRows = (
  root: Element | null
): { rows: RenderedLogRow[]; top: number } | undefined => {
  const container = scrollContainerOf(root);
  if (container == null) return undefined;
  const rows = Array.from(
    container.querySelectorAll(`.${logViewerStyles.logViewerListItem}`)
  ).map((row) => ({
    lineNumber: Number(
      row.querySelector(`.${logViewerStyles.logViewerIndex}`)?.textContent
    ),
    bottom: row.getBoundingClientRect().bottom,
  }));
  return { rows, top: container.getBoundingClientRect().top };
};

/**
 * Names the scroll container, which takes keyboard focus, for screen readers.
 */
export const nameLogScroller = (root: Element | null, label: string) => {
  const container = scrollContainerOf(root);
  if (container == null) return;
  container.setAttribute("role", "group");
  container.setAttribute("aria-label", label);
};
