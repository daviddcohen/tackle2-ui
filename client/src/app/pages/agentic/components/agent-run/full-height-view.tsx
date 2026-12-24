import * as React from "react";
import { css } from "@patternfly/react-styles";
import display from "@patternfly/react-styles/css/utilities/Display/display";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";

import { LOG_VIEWER_BODY_CLASS } from "./logs/log-viewer-dom";

import "./full-height-view.css";

/** Defined in full-height-view.css. */
export const FULL_HEIGHT_FLOOR_CLASS = "agent-run-full-height-floor";

/**
 * Classes for the content of a full height view. It takes the height that the
 * view has, at least 480 px, and scrolls inside. Its flex basis is 0, so that
 * long content does not make the page taller.
 */
export const FILLS_FULL_HEIGHT_VIEW = `${flex.flexGrow_1} ${flex.flexBasis_0} ${FULL_HEIGHT_FLOOR_CLASS}`;

/**
 * Fills the rest of the page with a transcript, a log or a YAML document. It
 * needs a filled `PageSection` around it.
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
 * The height of LogViewer's body in pixels, once it is measured. LogViewer
 * reads the height only when it renders, so the caller has to render it again.
 */
export const useLogViewerHeight = (
  regionRef: React.RefObject<HTMLElement>,
  isShown: boolean
): number | undefined => {
  const [height, setHeight] = React.useState<number>();
  // A layout effect would be too early, because a parent can own the ref.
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
