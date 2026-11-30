import * as React from "react";

import { AgentRunLogSource, RunStatus, StageAgentRun } from "@app/agentic";
import { AgentRunContainerLog, useAgentRunLogs } from "@app/queries/agentic";

import {
  ALL_CONTAINERS,
  LogContainerChoice,
  MappedLines,
  defaultLogContainer,
  mainContainer,
  mapAppended,
  prefixLine,
} from "./agent-run-logs-helpers";

/** One container's log, or the merged log, as the view shows it. */
export interface ShownLog {
  lines: string[];
  isLive: boolean;
  isLoading: boolean;
  /** A failure other than "no such container". */
  error: unknown;
  isNotFound: boolean;
  lastUpdatedAt?: number;
  refetch: () => void;
}

/**
 * The log viewer shows the lines read (kept when a later read fails), unless
 * the container has no log.
 */
export const showsLogLines = (log: ShownLog) =>
  log.lines.length > 0 && !log.isNotFound;

/**
 * Live while the pod writes it: the source the log read says, or, before
 * the first read (and while the pod has written nothing yet), the agent
 * run's own.
 */
const isLiveLog = (
  log: AgentRunContainerLog,
  fallback: AgentRunLogSource | undefined
) => (log.source ?? fallback) === "live" && !log.complete;

const fromContainer = (
  log: AgentRunContainerLog,
  fallback: AgentRunLogSource | undefined
): ShownLog => ({
  lines: log.lines,
  isLive: isLiveLog(log, fallback),
  isLoading: log.isLoading,
  error: log.isNotFound ? null : log.error,
  isNotFound: log.isNotFound,
  lastUpdatedAt: log.lastUpdatedAt,
  refetch: log.refetch,
});

/**
 * The "All containers" lines, kept per container from the last render
 * (state adjusted while rendering), so a poll prefixes only the new lines
 * and an unchanged log keeps its array.
 */
const useMergedLines = (logs: AgentRunContainerLog[], enabled: boolean) => {
  const [cache, setCache] = React.useState<{
    parts: Map<string, MappedLines<string>>;
    merged: string[];
  }>({ parts: new Map(), merged: [] });
  if (!enabled) return cache.merged;
  let changed = cache.parts.size !== logs.length;
  const parts = new Map<string, MappedLines<string>>();
  logs.forEach(({ container, lines }) => {
    const previous = cache.parts.get(container);
    const output = mapAppended(previous, lines, (line) =>
      prefixLine(container, line)
    );
    if (output !== previous?.output) changed = true;
    parts.set(container, { input: lines, output });
  });
  if (!changed) return cache.merged;
  const merged = logs.flatMap(
    ({ container }) => parts.get(container)?.output ?? []
  );
  setCache({ parts, merged });
  return merged;
};

/**
 * The log the view shows: the container the user picked, or by default the
 * main one (`defaultLogContainer`), or all of them merged. The main log
 * decides the default, so it is read unless the user picked another
 * container alone.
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
  const mergedLines = useMergedLines(logsInOrder, choice === ALL_CONTAINERS);

  if (choice !== ALL_CONTAINERS && logsInOrder.length === 1) {
    return {
      choice,
      main,
      shown: fromContainer(logsInOrder[0], agentRun.logSource),
    };
  }
  // Merged: a container the pod does not have adds nothing.
  const updated = logsInOrder
    .map((log) => log.lastUpdatedAt)
    .filter((at): at is number => at != null);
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
      lastUpdatedAt: updated.length > 0 ? Math.min(...updated) : undefined,
      refetch: () => {
        logsInOrder.forEach((log) => log.refetch());
      },
    },
  };
};
