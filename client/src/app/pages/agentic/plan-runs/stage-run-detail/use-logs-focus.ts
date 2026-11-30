import * as React from "react";
import { useLocation } from "react-router-dom";

import { RunStatus } from "@app/agentic";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";

/**
 * The stage page's ways into its Logs tab and where focus lands there.
 *
 * "View logs" (the alert's link, the transcript's button) lands focus on
 * the log. The request is honoured right away or not at all: when the log
 * cannot show yet (the agent runs are loading or failed), focus goes to the
 * Logs tab panel (`logsPanelId`) instead, and leaving the Logs tab drops a
 * request, so focus never jumps later while the user is elsewhere. A failed
 * stage opened on its Logs tab (the plan run's "Review stage" link) brings
 * the log into view once, but leaves focus where the page load puts it.
 *
 * Without the Logs tab (`isLogsShown` false: the server reports no logs)
 * there is no way in: `viewLogsTo` and both actions are undefined.
 */
export const useLogsFocus = ({
  isLogsShown,
  activeTab,
  setActiveTab,
  logsPanelId,
  hasAgentRun,
  stageStatus,
}: {
  isLogsShown: boolean;
  activeTab: string;
  setActiveTab: (tab: "logs") => void;
  logsPanelId: string;
  /** The shown agent run is listed: its log can take focus. */
  hasAgentRun: boolean;
  stageStatus?: RunStatus;
}) => {
  const [logsFocus, setLogsFocus] = React.useState<
    "log" | "panel" | "scroll"
  >();
  const isOnLogs = activeTab === "logs";
  const onFocused = React.useCallback(() => setLogsFocus(undefined), []);
  React.useEffect(() => {
    if (logsFocus == null) return;
    if (isOnLogs && logsFocus === "panel") {
      document.getElementById(logsPanelId)?.focus();
    }
    if (!isOnLogs || logsFocus === "panel") setLogsFocus(undefined);
  }, [isOnLogs, logsFocus, logsPanelId]);
  const isOpenedOnLogs = React.useRef(isOnLogs);
  React.useEffect(() => {
    if (!isOpenedOnLogs.current || stageStatus == null || !hasAgentRun) {
      return;
    }
    isOpenedOnLogs.current = false;
    if (stageStatus === "Failed" && isOnLogs) setLogsFocus("scroll");
  }, [stageStatus, hasAgentRun, isOnLogs]);

  // The Logs tab of this page, keeping the trail and the application.
  const location = useLocation();
  if (!isLogsShown) {
    return { onFocused };
  }
  const logsSearch = new URLSearchParams(location.search);
  logsSearch.set("tab", "logs");
  const viewLogsTo: LinkTarget = {
    to: { pathname: location.pathname, search: `?${logsSearch.toString()}` },
    state: location.state,
  };
  const requestLogsFocus = () => setLogsFocus(hasAgentRun ? "log" : "panel");
  return {
    /** The alert's "View logs" link. */
    viewLogsTo,
    /** Followed with `viewLogsTo`: focus the log once it shows. */
    onViewLogs: requestLogsFocus,
    /** The transcript's "View logs": opens the tab and focuses the log. */
    viewLogs: () => {
      requestLogsFocus();
      setActiveTab("logs");
    },
    /** What the log does once it shows: take focus, or only scroll into view. */
    focusRequest:
      logsFocus === "log"
        ? ("focus" as const)
        : logsFocus === "scroll"
          ? ("scroll" as const)
          : undefined,
    onFocused,
  };
};
