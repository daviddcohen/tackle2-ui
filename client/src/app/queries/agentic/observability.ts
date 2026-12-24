/**
 * TanStack Query hooks for what an agent run did: the agent runs of a plan
 * run, and the resource, the transcript and the container logs of each.
 *
 * Every hook polls while its run is live and reads once more when the run
 * stops (`useReadOnStop`), so that the last lines and the final usage show.
 *
 * The transcript and the logs are proposed routes, read only with
 * `agentRunTranscript` and `agentRunLogs`.
 */
import { useEffect, useRef } from "react";
import {
  QueryKey,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  AgentRunLogChunk,
  AgentRunLogSource,
  AgentRunTranscript,
  AgentRunTranscriptChunk,
  RunStatus,
  StageAgentRun,
  isAwaitingDecision,
  isTerminalRunPhase,
} from "@app/agentic";
import {
  StageAgentRunsContext,
  foldTranscript,
  parseRecordedTranscript,
} from "@app/agentic/adapters";
import { capabilities } from "@app/agentic/capabilities";
import {
  PlanRunRead,
  getAgentRunLog,
  getAgentRunResource,
  getAgentRunTranscript,
  getPlanRunAgentRuns,
  readStageAgentRunsContext,
} from "@app/api/rest/agentic";

import { pollThroughTransientErrors } from "../agentic-polling";
import { agenticRetry, isNotFoundError } from "../retry";

import { agenticKeys } from "./keys";
import {
  POLL_AWAITING_DECISION_MS,
  POLL_FAST_MS,
  POLL_RUN_MS,
  isUsableId,
} from "./policy";
import { useReadWithRunContext } from "./run-context";

const GROUP = "agentRunObservability";

export const agentRunObservabilityKeys = {
  all: agenticKeys.group(GROUP),
  planRun: (name: string) => agenticKeys.list(GROUP, { planRun: name }),
  context: agenticKeys.list(GROUP, "context"),
  resource: (name: string) => agenticKeys.detail(GROUP, name),
  transcript: (name: string) =>
    [...agenticKeys.group(GROUP), "transcript", name] as const,
  log: (name: string, container: string) =>
    [...agenticKeys.group(GROUP), "log", name, container] as const,
};

/**
 * How often a query reads while its run is in `phase`. A read that failed
 * after the run ended is tried again, because it was the last one.
 */
const pollInterval = (
  query: Parameters<typeof pollThroughTransientErrors>[0],
  phase: RunStatus | undefined,
  liveMs: number
): number | false => {
  if (phase == null) return false;
  if (isTerminalRunPhase(phase) && query.state.status !== "error") return false;
  return pollThroughTransientErrors(
    query,
    isAwaitingDecision(phase) ? POLL_AWAITING_DECISION_MS : liveMs
  );
};

/**
 * Calls `read` when a run that the page follows ends or stops for a
 * decision. The last poll can be older than the run's last output, and the
 * next one is 30 seconds away or never comes. `read` would only join a first
 * read that is under way, so it waits for that one to finish.
 */
const useReadOnStop = (
  phase: RunStatus | undefined,
  isEnabled: boolean,
  isFirstRead: boolean,
  read: () => void
) => {
  const previousPhase = useRef(phase);
  useEffect(() => {
    if (isFirstRead && previousPhase.current != null) return;
    const previous = previousPhase.current;
    previousPhase.current = phase;
    if (!isEnabled || previous == null || previous === phase) return;
    if (isAwaitingDecision(phase) || isTerminalRunPhase(phase)) read();
  });
};

/**
 * Everything the agent runs are joined with, in one cached query. It is in this
 * group so that renaming a Model or an application reads it again.
 */
const stageAgentRunsContext = {
  queryKey: agentRunObservabilityKeys.context,
  queryFn: readStageAgentRunsContext,
};

/** The applications without a name in `context`. */
const lackingApplications = (
  agentRuns: readonly StageAgentRun[],
  { applicationNames }: StageAgentRunsContext
) =>
  agentRuns.flatMap(({ application }) =>
    application == null || applicationNames?.has(application.id)
      ? []
      : [`application:${application.id}`]
  );

/** One array for every render, so that a memo over it does not run again. */
const NO_AGENT_RUNS: StageAgentRun[] = [];

/**
 * The agent runs of a plan run, one for each started stage. Their names come
 * from the plan run in the cache, or from a read of it.
 */
export const useFetchPlanRunAgentRuns = (
  name: string | undefined,
  runPhase: RunStatus | undefined
) => {
  const queryClient = useQueryClient();
  const readWithContext = useReadWithRunContext(stageAgentRunsContext);
  const isEnabled = isUsableId(name);
  const { data, isInitialLoading, error, refetch } = useQuery({
    queryKey: agentRunObservabilityKeys.planRun(name ?? ""),
    queryFn: () => {
      const run =
        queryClient.getQueryData<PlanRunRead>(
          agenticKeys.detail("planRuns", name ?? "")
        )?.workflowRun ??
        name ??
        "";
      return readWithContext(
        (context) => getPlanRunAgentRuns(run, context),
        lackingApplications
      );
    },
    enabled: isEnabled,
    retry: agenticRetry,
    // A deleted plan run keeps its last phase here, so its own 404 has to end
    // the polling.
    refetchInterval: (_agentRuns, query) =>
      isNotFoundError(
        queryClient.getQueryState(agenticKeys.detail("planRuns", name ?? ""))
          ?.error
      )
        ? false
        : pollInterval(query, runPhase, POLL_RUN_MS),
  });
  useReadOnStop(runPhase, isEnabled, isInitialLoading, refetch);
  return {
    agentRuns: data ?? NO_AGENT_RUNS,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
  };
};

/** The AgentRun resource, for the YAML and JSON view. */
export const useFetchAgentRunResource = (
  name: string | undefined,
  phase: RunStatus | undefined
) => {
  const isEnabled = isUsableId(name);
  const { data, isInitialLoading, error, refetch } = useQuery({
    queryKey: agentRunObservabilityKeys.resource(name ?? ""),
    queryFn: () => getAgentRunResource(name ?? ""),
    enabled: isEnabled,
    retry: agenticRetry,
    refetchInterval: (_agentRun, query) =>
      pollInterval(query, phase, POLL_RUN_MS),
  });
  useReadOnStop(phase, isEnabled, isInitialLoading, refetch);
  return {
    agentRun: data,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
  };
};

/** The Hub answers 404 until something is recorded. */
const NO_RECORDING: AgentRunTranscript = { status: "none", entries: [] };

interface AgentRunTranscriptState {
  /** The recorded lines, not parsed yet. */
  lines: string[];
  /** The line to read from next. */
  nextOffset: number;
  transcript: AgentRunTranscript;
}

const NO_RECORDING_STATE: AgentRunTranscriptState = {
  lines: [],
  nextOffset: 0,
  transcript: NO_RECORDING,
};

/**
 * Adds the lines that were read and folds all of them again, because an update
 * can change an earlier entry.
 */
const appendTranscriptChunk = (
  held: AgentRunTranscriptState,
  { status, skipReason, lines: read, nextOffset }: AgentRunTranscriptChunk
): AgentRunTranscriptState => {
  const recording = { status, ...(skipReason != null ? { skipReason } : {}) };
  if (status === "skipped") {
    return {
      lines: [],
      nextOffset: 0,
      transcript: { ...recording, entries: [] },
    };
  }
  const lines = read.length > 0 ? [...held.lines, ...read] : held.lines;
  const entries =
    lines === held.lines
      ? held.transcript.entries
      : foldTranscript(parseRecordedTranscript(lines.join("\n"))).entries;
  return { lines, nextOffset, transcript: { ...recording, entries } };
};

const selectTranscript = ({ transcript }: AgentRunTranscriptState) =>
  transcript;

/**
 * The transcript of an agent run. Each read asks only for the lines after
 * those the page holds. A 404 means that nothing is recorded yet.
 *
 * Without `agentRunTranscript` nothing is read and `isUnavailable` is true.
 */
export const useFetchAgentRunTranscript = (
  name: string | undefined,
  phase: RunStatus | undefined
) => {
  const queryClient = useQueryClient();
  const isEnabled = capabilities.agentRunTranscript && isUsableId(name);
  const { data, isInitialLoading, error, refetch } = useQuery({
    queryKey: agentRunObservabilityKeys.transcript(name ?? ""),
    queryFn: async ({ queryKey }) => {
      const held =
        queryClient.getQueryData<AgentRunTranscriptState>(queryKey) ??
        NO_RECORDING_STATE;
      try {
        return appendTranscriptChunk(
          held,
          await getAgentRunTranscript(name ?? "", held.nextOffset)
        );
      } catch (failure) {
        if (isNotFoundError(failure)) return NO_RECORDING_STATE;
        throw failure;
      }
    },
    select: selectTranscript,
    enabled: isEnabled,
    retry: agenticRetry,
    // Whether a run is recorded is decided when it starts, so this never
    // changes.
    refetchInterval: (transcript, query) =>
      transcript?.status === "skipped"
        ? false
        : pollInterval(query, phase, POLL_FAST_MS),
  });
  useReadOnStop(phase, isEnabled, isInitialLoading, refetch);
  return {
    transcript: data,
    isUnavailable: !capabilities.agentRunTranscript,
    isLoading: isInitialLoading,
    fetchError: error,
    refetch,
  };
};

interface AgentRunLogState {
  /** The complete lines. */
  lines: string[];
  /** The start of a line that is still being written. */
  partial: string;
  /**
   * The lines with the partial one. They are kept here so that a render does
   * not build a new array, which the merged log would take for a change.
   */
  shownLines: string[];
  /**
   * The byte of `source` to read from next. A log that was read by line has
   * none.
   */
  nextOffset?: number;
  source?: AgentRunLogSource;
  /** The run is not recorded, and no pod has its log any more. */
  isNotRecorded?: boolean;
}

const EMPTY_LOG: AgentRunLogState = {
  lines: [],
  partial: "",
  shownLines: [],
  nextOffset: 0,
};

/**
 * Adds what was read. A read by line starts after the complete lines, so it
 * brings the unfinished line again. If the saved copy ends before that line,
 * the read is empty and the line is kept.
 */
const appendLogChunk = (
  held: AgentRunLogState,
  chunk: AgentRunLogChunk
): AgentRunLogState => {
  const carried = chunk.offset != null || chunk.text === "" ? held.partial : "";
  const parts = (carried + chunk.text).split("\n");
  const partial = parts.pop() ?? "";
  const lines = parts.length > 0 ? [...held.lines, ...parts] : held.lines;
  return {
    lines,
    partial,
    shownLines: partial === "" ? lines : [...lines, partial],
    nextOffset: chunk.nextOffset,
    source: chunk.source,
    isNotRecorded: chunk.isNotRecorded,
  };
};

/**
 * Reads the log from where the page is. The offsets of the live log and of its
 * saved copy differ, because the copy is redacted, but their lines are the
 * same. So when the pod is gone, the log is read on by line.
 */
const readLogOn = async (
  held: AgentRunLogState,
  name: string,
  container: string
): Promise<AgentRunLogChunk> => {
  const byLine = () =>
    getAgentRunLog({ name, container, line: held.lines.length });
  if (held.nextOffset == null || held.source === "saved") return byLine();
  const chunk = await getAgentRunLog({
    name,
    container,
    offset: held.nextOffset,
  });
  return held.source != null && chunk.source !== held.source ? byLine() : chunk;
};

export interface AgentRunContainerLog {
  container: string;
  /** Every line, with an unfinished last one. */
  lines: string[];
  source?: AgentRunLogSource;
  /** The run is not recorded, and no pod has its log any more. */
  isNotRecorded: boolean;
  /** The agent run ended, so its log does not grow any more. */
  complete: boolean;
  isLoading: boolean;
  error: unknown;
  isNotFound: boolean;
  refetch: () => void;
}

/**
 * The logs of some containers of an agent run, in the order given. Each read
 * asks only for the text after what the page holds.
 *
 * Without `agentRunLogs` nothing is read.
 */
export const useAgentRunLogs = (
  name: string | undefined,
  containers: readonly string[],
  phase: RunStatus | undefined
): AgentRunContainerLog[] => {
  const queryClient = useQueryClient();
  const isEnabled = capabilities.agentRunLogs && isUsableId(name);
  const isLive = phase == null || !isTerminalRunPhase(phase);
  const results = useQueries({
    // The phase is not in the key: a run that ends has the same log.
    // eslint-disable-next-line @tanstack/query/exhaustive-deps
    queries: containers.map((container) => ({
      queryKey: agentRunObservabilityKeys.log(name ?? "", container),
      queryFn: async ({ queryKey }: { queryKey: QueryKey }) => {
        const held =
          queryClient.getQueryData<AgentRunLogState>(queryKey) ?? EMPTY_LOG;
        try {
          const chunk = await readLogOn(held, name ?? "", container);
          // The Hub answers with an empty saved copy before the pod writes.
          // An agent whose stage waits for a decision has already ended.
          const isUnwritten =
            isLive &&
            !isAwaitingDecision(phase) &&
            chunk.source === "saved" &&
            chunk.text === "";
          return isUnwritten ? held : appendLogChunk(held, chunk);
        } catch (failure) {
          // It answers 404 before the pod starts.
          if (isLive && isNotFoundError(failure)) return held;
          throw failure;
        }
      },
      enabled: isEnabled && isUsableId(container),
      retry: agenticRetry,
      refetchInterval: (
        _log: AgentRunLogState | undefined,
        query: Parameters<typeof pollInterval>[0]
      ) => pollInterval(query, phase, POLL_FAST_MS),
    })),
  });
  const isFirstRead = results.some((result) => result.isInitialLoading);
  useReadOnStop(phase, isEnabled, isFirstRead, () =>
    results.forEach((result) => void result.refetch())
  );
  return results.map((result, index) => ({
    container: containers[index],
    lines: result.data?.shownLines ?? EMPTY_LOG.shownLines,
    source: result.data?.source,
    isNotRecorded: result.data?.isNotRecorded ?? false,
    complete: !isLive,
    isLoading: result.isInitialLoading,
    error: result.error,
    isNotFound: isNotFoundError(result.error),
    refetch: () => {
      result.refetch();
    },
  }));
};
