/**
 * What one stage's agent run did, while it runs and after its pod is gone.
 *
 * Each stage of a plan run is one AgentRun with its own pod and its own live
 * session, and a retry is a new AgentRun. The adapters fill these types, so
 * that the pages never read the wire formats.
 *
 * Recorded transcripts and logs wait for the backend (`agentRunTranscript` and
 * `agentRunLogs` in `capabilities.ts`).
 */
import type { AgentRunSkill } from "@app/api/agentic/proposed";

import { isTerminalRunPhase } from "./projection";
import {
  AgentRunPush,
  AgentRunVerification,
  AgentTestRun,
  EntityId,
  HubRef,
  PlanRun,
  RunStatus,
  StageMessage,
} from "./types";

/**
 * State of the recording of an agent run's transcript.
 * - `recording`: the run is live and its transcript is being saved.
 * - `complete`: the run ended and nothing was lost.
 * - `incomplete`: the run ended, but parts were not recorded.
 * - `skipped`: the run is not recorded, by design.
 * - `none`: no recording exists, or none exists yet.
 */
export type AgentRunRecordingStatus =
  "recording" | "complete" | "incomplete" | "skipped" | "none";

/** Why a run is not recorded, in the words of the proposed transcript route. */
export const RECORDING_SKIP_REASONS = {
  approve: "approveMode",
  askUser: "askUser",
  /** The run has `spec.recording.enabled: false`. */
  disabled: "disabled",
  /** The install has no place to save recordings. */
  noSink: "noSink",
} as const;

/** Where a log is read from: the pod, or the saved copy when no pod has it. */
export type AgentRunLogSource = "live" | "saved";

/**
 * Token and context usage of one agent run. An absent field means that the run
 * did not report it, never that it is zero.
 */
export interface AgentRunUsage {
  /** Tokens in the context window now. */
  contextUsed?: number;
  contextSize?: number;
  /** Highest context occupancy seen during the run. */
  peakContextUsed?: number;
  /** Times the runtime compacted the context. */
  compactions?: number;
  /** Tokens over the whole session. */
  inputTokens?: number;
  outputTokens?: number;
  turnsUsed?: number;
  maxTurns?: number;
  /** Cost so far, as the agent's runtime reported it. */
  cost?: number;
  /** ISO 4217 code of `cost`. */
  currency?: string;
  model?: string;
}

/** The AgentRun behind one plan run stage. */
export interface StageAgentRun {
  /** AgentRun `metadata.name`. It is opaque, so never parse it. */
  name: string;
  runId: EntityId;
  stageId: EntityId;
  /**
   * The application that this agent run works on, if the AgentRun names one.
   */
  application?: HubRef;
  /** The agent run's phase, or `AwaitingApproval` when its stage waits. */
  phase: RunStatus;
  /** Sandbox pod (`status.sandboxName`). */
  podName?: string;
  /**
   * Whether the agent accepts live sessions. The Running phase starts before
   * the agent listens, so a page connects only once this is true. It is absent
   * when the AgentRun does not report it.
   */
  acpReady?: boolean;
  /** Pod containers with a log, in start order (`["skill-loader", "agent"]`). */
  containers: string[];
  startedAt?: string;
  completedAt?: string;
  usage?: AgentRunUsage;
  /**
   * The skills that its Agent brought, from the proposed `status.skills`. They
   * are absent until the pod is built.
   */
  skills?: AgentRunSkill[];
  logSource?: AgentRunLogSource;
  /** The messages of its live session, if the backend reports them. */
  liveMessages?: StageMessage[];
  /** Why it failed. Only a failed agent run has it. */
  failureReason?: string;
  /** Why it has not started yet. Only a Pending agent run has it. */
  waitingReason?: string;
  /**
   * The verdict on the code that it pushed. It is absent until the run ends.
   */
  verification?: AgentRunVerification;
  /** What it left on its branch. It is absent when the run does not say. */
  push?: AgentRunPush;
}

/**
 * The containers of an agent run's pod that write a log, in start order. The
 * controller starts the `skill-loader` init container before the agent.
 */
export const AGENT_RUN_CONTAINERS = ["skill-loader", "agent"] as const;

/**
 * An agent test run as an agent run, for the transcript and log views. It
 * belongs to no plan run, so `runId` and `stageId` are empty.
 */
export const testRunAgentRun = (run: AgentTestRun): StageAgentRun => ({
  name: run.id,
  runId: "",
  stageId: "",
  ...(run.application != null ? { application: run.application } : {}),
  phase: run.phase,
  ...(run.acpReady != null ? { acpReady: run.acpReady } : {}),
  containers: [...AGENT_RUN_CONTAINERS],
  ...(run.startedAt != null ? { startedAt: run.startedAt } : {}),
});

export const stageAgentRunsOf = (
  agentRuns: readonly StageAgentRun[],
  stageId: EntityId
): StageAgentRun[] =>
  agentRuns.filter((agentRun) => agentRun.stageId === stageId);

/**
 * Adds what only the agent runs know to the stages of a plan run: when a stage
 * started and ended, and why it failed. The agent runs are read on their own,
 * so the plan run also shows while they load or when they cannot be read.
 */
export const withStageAgentRuns = (
  planRun: PlanRun,
  agentRuns: readonly StageAgentRun[]
): PlanRun =>
  agentRuns.length === 0
    ? planRun
    : {
        ...planRun,
        stageRuns: planRun.stageRuns.map((stage) => {
          const agentRun = stageAgentRunsOf(agentRuns, stage.stageId)[0];
          if (agentRun == null) return stage;
          const startedAt = stage.startedAt ?? agentRun.startedAt;
          const completedAt =
            stage.completedAt ??
            (isTerminalRunPhase(stage.status)
              ? agentRun.completedAt
              : undefined);
          const output =
            stage.output ??
            (stage.status === "Failed" ? agentRun.failureReason : undefined);
          return {
            ...stage,
            ...(startedAt != null ? { startedAt } : {}),
            ...(completedAt != null ? { completedAt } : {}),
            ...(output != null ? { output } : {}),
          };
        }),
      };

export type TranscriptToolCallStatus =
  "pending" | "inProgress" | "completed" | "failed";

export type TranscriptPlanEntryStatus = "pending" | "inProgress" | "completed";

/** A file change of a tool call. A new file has no `oldText`. */
export interface TranscriptDiff {
  path: string;
  oldText?: string;
  newText: string;
}

/**
 * One entry of a transcript. A message holds all of its streamed chunks, a tool
 * call holds its latest update, and a plan holds its latest version. `at` is
 * when the first of them was recorded.
 */
export type TranscriptEntry =
  | {
      kind: "message";
      id: string;
      at: string;
      /** `user` is a person who steered the agent while it worked. */
      role: "agent" | "user";
      text: string;
    }
  | { kind: "thought"; id: string; at: string; text: string }
  | {
      kind: "toolCall";
      id: string;
      at: string;
      toolCallId: string;
      title: string;
      toolKind?: string;
      status: TranscriptToolCallStatus;
      output?: string;
      diffs?: TranscriptDiff[];
    }
  | {
      kind: "plan";
      id: string;
      at: string;
      entries: { content: string; status: TranscriptPlanEntryStatus }[];
    }
  /**
   * A question that the agent asked a person. `askId` is the id of the request
   * that carried it.
   */
  | { kind: "question"; id: string; at: string; askId: string; text: string }
  /** A notice of the agent's runtime, such as "Context compacted". */
  | { kind: "status"; id: string; at: string; text: string }
  /** Nothing was recorded between `from` and `to`. */
  | { kind: "gap"; id: string; from: string; to: string };

export interface AgentRunTranscript {
  status: AgentRunRecordingStatus;
  skipReason?: string;
  entries: TranscriptEntry[];
}

/** One read of a recorded transcript. Offsets count lines. */
export interface AgentRunTranscriptChunk {
  status: AgentRunRecordingStatus;
  skipReason?: string;
  /** The complete lines that were read, not parsed yet. */
  lines: string[];
  /** The offset of the next read. */
  nextOffset: number;
}

/**
 * One read of a log. An offset counts the bytes of one source only, because the
 * saved copy is redacted and the same line starts elsewhere in it.
 */
export interface AgentRunLogChunk {
  container: string;
  source: AgentRunLogSource;
  /** Where this read started. It is absent when the log was read by line. */
  offset?: number;
  /**
   * The offset of the next read. It is absent when the log was read by line.
   */
  nextOffset?: number;
  text: string;
  /** The run is not recorded, and no pod has its log any more. */
  isNotRecorded?: boolean;
}
