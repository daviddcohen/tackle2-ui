import * as React from "react";

import { AgentRunLogSource, RunStatus, StageAgentRun } from "@app/agentic";
import { AgentRunContainerLog, useAgentRunLogs } from "@app/queries/agentic";

import {
  ALL_CONTAINERS,
  LogContainerChoice,
  defaultLogContainer,
  mainContainer,
  prefixLine,
} from "./agent-run-logs-helpers";

/** One container's log, or all of them merged. */
export interface ShownLog {
  lines: string[];
  isLive: boolean;
  isLoading: boolean;
  /** Any failure but a missing container. */
  error: unknown;
  isNotFound: boolean;
  /** The run is not recorded, and no pod has its log any more. */
  isNotRecorded: boolean;
  refetch: () => void;
}

/** Whether the log viewer shows, instead of a message. */
export const showsLogLines = (log: ShownLog) =>
  log.lines.length > 0 && !log.isNotFound;

/** Before the first read names a source, the agent run's own source counts. */
const isLiveLog = (
  log: AgentRunContainerLog,
  fallback: AgentRunLogSource | undefined
) => (log.source ?? fallback ?? "live") === "live" && !log.complete;

const fromContainer = (
  log: AgentRunContainerLog,
  fallback: AgentRunLogSource | undefined
): ShownLog => ({
  lines: log.lines,
  isLive: isLiveLog(log, fallback),
  isLoading: log.isLoading,
  error: log.isNotFound ? null : log.error,
  isNotFound: log.isNotFound,
  isNotRecorded: log.isNotRecorded,
  refetch: log.refetch,
});

/**
 * All logs, one after the other. The array changes only with a log, because
 * LogViewer parses a new one from the start.
 */
const useMergedLines = (logs: AgentRunContainerLog[]) => {
  const [merged, setMerged] = React.useState<{
    logs: AgentRunContainerLog[];
    lines: string[];
  }>({ logs: [], lines: [] });
  const isUnchanged =
    logs.length === merged.logs.length &&
    logs.every((log, index) => log.lines === merged.logs[index].lines);
  if (isUnchanged) return merged.lines;
  const lines = logs.flatMap((log) =>
    log.lines.map((line) => prefixLine(log.container, line))
  );
  setMerged({ logs, lines });
  return lines;
};

/**
 * Reads the log that the view shows. The agent's log is also read until the
 * user picks another one, because it decides which log shows first.
 */
export const useShownLog = (
  agentRun: StageAgentRun,
  phase: RunStatus,
  pickedContainer: LogContainerChoice | undefined
): { choice: LogContainerChoice; main: string; shown: ShownLog } => {
  const { containers } = agentRun;
  const main = mainContainer(containers);
  const readsMain =
    pickedContainer == null ||
    pickedContainer === main ||
    pickedContainer === ALL_CONTAINERS;
  const [mainLog] = useAgentRunLogs(
    agentRun.name,
    readsMain ? [main] : [],
    phase
  );
  const choice = pickedContainer ?? defaultLogContainer(mainLog, containers);
  const otherLogs = useAgentRunLogs(
    agentRun.name,
    (choice === ALL_CONTAINERS ? containers : [choice]).filter(
      (container) => container !== main
    ),
    phase
  );
  const logsInOrder = (choice === ALL_CONTAINERS ? containers : [choice])
    .map((container) =>
      container === main
        ? mainLog
        : otherLogs.find((log) => log.container === container)
    )
    .filter((log): log is AgentRunContainerLog => log != null);
  const mergedLines = useMergedLines(
    choice === ALL_CONTAINERS ? logsInOrder : []
  );

  if (choice !== ALL_CONTAINERS && logsInOrder.length === 1) {
    return {
      choice,
      main,
      shown: fromContainer(logsInOrder[0], agentRun.logSource),
    };
  }
  // A container that the pod does not have adds nothing to the merged log.
  return {
    choice,
    main,
    shown: {
      lines: mergedLines,
      isLive: logsInOrder.some((log) => isLiveLog(log, agentRun.logSource)),
      isLoading: logsInOrder.some((log) => log.isLoading),
      error: logsInOrder.find((log) => log.error != null && !log.isNotFound)
        ?.error,
      isNotFound:
        logsInOrder.length > 0 && logsInOrder.every((log) => log.isNotFound),
      isNotRecorded: logsInOrder.some((log) => log.isNotRecorded),
      refetch: () => {
        logsInOrder.forEach((log) => log.refetch());
      },
    },
  };
};
