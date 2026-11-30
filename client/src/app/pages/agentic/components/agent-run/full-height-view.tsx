import * as React from "react";
import { css } from "@patternfly/react-styles";
import display from "@patternfly/react-styles/css/utilities/Display/display";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";

import { LOG_VIEWER_BODY_CLASS } from "./logs/log-viewer-dom";

import "./full-height-view.css";

/** The class of the floor rule in full-height-view.css. */
export const FULL_HEIGHT_FLOOR_CLASS = "agent-run-full-height-floor";

/**
 * The classes of what fills a full height view once it shows (the chat, the
 * log, the YAML document): it takes the height the view has, never less
 * than 480 px, and its content scrolls inside. Its flex basis is 0, so a
 * long transcript or log never makes the page taller. Loading, empty and
 * error states do not fill the view: they keep their own height.
 */
export const FILLS_FULL_HEIGHT_VIEW = `${flex.flexGrow_1} ${flex.flexBasis_0} ${FULL_HEIGHT_FLOOR_CLASS}`;

/**
 * A full height view of an agent run (the transcript, the log, the YAML),
 * laid out with CSS like Task details: a flex column that takes the rest of
 * a filled `PageSection`, for what fills it (`FILLS_FULL_HEIGHT_VIEW`) to
 * reach the bottom of the page. The page scrolls only when there is less
 * room than its 480 px floor.
 */
export const FullHeightView: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div
    className={css(
      display.displayFlex,
      flex.flexDirectionColumn,
      flex.flexGrow_1,
      flex.flexBasis_0
    )}
  >
    {children}
  </div>
);

/**
 * The height in pixels of the log viewer's body inside `regionRef`, while
 * `isShown`. CSS sizes the body, but `LogViewer` sizes its list to the
 * height the body has when it renders: one ResizeObserver on the body
 * reports every change of that height (the window, an alert above the
 * view, a longer status line above the log), for the log viewer to render
 * again at it. Undefined until measured.
 */
export const useLogViewerHeight = (
  regionRef: React.RefObject<HTMLElement>,
  isShown: boolean
): number | undefined => {
  const [height, setHeight] = React.useState<number>();
  // A passive effect, not a layout effect: the region may belong to a
  // parent, whose ref is attached only once the whole commit is done. A log
  // already loaded (back on its tab) shows in the commit that mounts both.
  React.useEffect(() => {
    const body = isShown
      ? regionRef.current?.querySelector<HTMLElement>(
          `.${LOG_VIEWER_BODY_CLASS}`
        )
      : null;
    if (body == null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(body.clientHeight));
    observer.observe(body);
    return () => observer.disconnect();
  }, [regionRef, isShown]);
  return height;
};
