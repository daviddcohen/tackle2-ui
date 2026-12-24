import * as React from "react";
import { useLocation } from "react-router";

import { RunStatus } from "@app/agentic";

/**
 * Focuses the log when "View logs" opens its tab. When the log cannot show
 * yet, the tab panel takes focus instead, so that focus never jumps later. A
 * failed stage opened on its Logs tab only scrolls to the log.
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
  hasAgentRun: boolean;
  stageStatus?: RunStatus;
}) => {
  const [logsFocus, setLogsFocus] = React.useState<
    "focus" | "scroll" | "panel"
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

  const location = useLocation();
  if (!isLogsShown) {
    return { onFocused };
  }
  const logsSearch = new URLSearchParams(location.search);
  logsSearch.set("tab", "logs");
  const viewLogsTo = `${location.pathname}?${logsSearch.toString()}`;
  const requestLogsFocus = () => setLogsFocus(hasAgentRun ? "focus" : "panel");
  return {
    viewLogsTo,
    onViewLogs: requestLogsFocus,
    viewLogs: () => {
      requestLogsFocus();
      setActiveTab("logs");
    },
    focusRequest: logsFocus !== "panel" ? logsFocus : undefined,
    onFocused,
  };
};
