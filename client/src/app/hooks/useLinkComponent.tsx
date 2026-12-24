import * as React from "react";
import { Link, type To } from "react-router";

/**
 * A router `Link` as the `component` of a PatternFly button. An inline
 * component would be a new type on every render, and React would mount the link
 * again and drop its focus.
 */
export const useLinkComponent = (to: To | undefined) => {
  const target = to === undefined ? undefined : JSON.stringify(to);
  return React.useMemo(() => {
    if (target === undefined) return undefined;
    const location: To = JSON.parse(target);
    return React.forwardRef<HTMLAnchorElement, object>(
      function RouterLink(props, ref) {
        return <Link {...props} ref={ref} to={location} />;
      }
    );
  }, [target]);
};
