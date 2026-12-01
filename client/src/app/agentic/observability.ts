/**
 * Run observability: what one stage's agent run did, while it runs and after
 * its pod is gone (agentic-controller#341).
 *
 * On the real backend a stage of one application's AgentWorkflowRun is one
 * AgentRun (`AgentWorkflowRun.status.stages[].agentRunName`): one sandbox
 * pod, one ACP session. A retry is a new AgentRun. A plan run on several
 * applications is one AgentWorkflowRun per application, so a stage has one
 * agent run per application (`StageAgentRun.application`), and the UI
 * groups them by stage (`stageAgentRunsOf`).
 *
 * Shapes follow the real backend: usage uses the field names of the usage
 * telemetry ADR (`konveyor/agentic-controller` PR 282, open), transcript
 * entries are folded from recorded ACP frames, and logs are read
 * incrementally by byte offset, like the endpoint of the `agentic-observability`
 * Hub branch (not in upstream Konveyor) that `konveyor/agentic-controller`
 * issue 341 proposes upstream.
 * The adapters (`adapters/agent-runs.ts`, `adapters/transcript.ts`) and
 * `api/rest/agentic/agent-run-observability.ts` map each field from its
 * source. Logs and the transcript come from
 * proposed routes, called only while their capability is on
 * (`agentRunLogs`, `agentRunTranscript` in `capabilities.ts`, which name
 * the backend piece each waits on).
 */
import { isTerminalRunPhase } from "./projection";
import {
  AgentRunVerification,
  AgentTestRun,
  ApplicationMigrationStageExecution,
  ApplicationMigrationView,
  EntityId,
  HubRef,
  PlanRun,
  RunStatus,
  StageApplicationStatus,
  StageMessage,
  StageRun,
} from "./types";

/**
 * State of an agent run's transcript recording (the `agentic-observability`
 * Hub branch recorder's `X-Transcript-Status`; `konveyor/agentic-controller`
 * issue 341 proposes it as `status.recording`).
 * - `recording`: the run is live and frames are being saved;
 * - `complete`: the run finished and nothing was lost;
 * - `incomplete`: the run finished but recording was interrupted (gaps);
 * - `skipped`: never recorded by design (approve mode or askUser runs);
 * - `none`: no recording exists.
 */
export type AgentRunRecordingStatus =
  | "recording"
  | "complete"
  | "incomplete"
  | "skipped"
  | "none";

/**
 * Why the recorder skips a run (`X-Transcript-Skip-Reason`, `agentic-observability`
 * Hub branch `record/gate.go`): recording must not change the fail-fast semantics of
 * runs a human answers.
 */
export const RECORDING_SKIP_REASONS = {
  approve: "approve mode",
  askUser: "askUser enabled",
} as const;

/** Where a log is read from: the live pod, or the copy saved after it ended. */
export type AgentRunLogSource = "live" | "saved";

/**
 * Token and context usage of one agent run, in the field names of the usage
 * telemetry ADR (agentic-controller PR 282, open). Every field
 * is optional: absent means "not reported", never zero. A provider that does
 * not meter context (goose on Bedrock reports `used: 0`) leaves
 * `contextUsed` absent.
 */
export interface AgentRunUsage {
  /** Tokens in the context window now (last `usage_update.used`). */
  contextUsed?: number;
  /** Context window size (`usage_update.contextLimit`, Gateway `spec.model.contextWindow`). */
  contextSize?: number;
  /** Highest context occupancy seen during the run. */
  peakContextUsed?: number;
  /** Times the runtime compacted the context. */
  compactions?: number;
  /** Accumulated over the session. */
  inputTokens?: number;
  outputTokens?: number;
  turnsUsed?: number;
  /** Turn budget (`spec.execution.maxTurns`). */
  maxTurns?: number;
  /** Cumulative cost as the runtime reported it (not computed by the platform). */
  cost?: number;
  /** ISO 4217 code of `cost`. */
  currency?: string;
  /** Model the run used. */
  model?: string;
}

/** The AgentRun behind one plan run stage, for one application of the run. */
export interface StageAgentRun {
  /** AgentRun `metadata.name`. Opaque: never parse it. */
  name: string;
  /** Plan run id. */
  runId: EntityId;
  stageId: EntityId;
  /**
   * The application this agent run works on (label
   * `konveyor.io/application`, else env `APP_ID`). Absent when the AgentRun
   * names none.
   */
  application?: HubRef;
  /** This agent run's own phase (the stage's status is the aggregate). */
  phase: RunStatus;
  /** Sandbox pod (`status.sandboxName`). */
  podName?: string;
  /**
   * Whether the agent's ACP endpoint accepts connections: true when the
   * AgentRun's `ACPReady` condition is True, false while it is not (not
   * listening yet, or the run ended). Absent when the AgentRun reports no
   * such condition. A live session dials only a Running agent run with
   * this true: Running starts before the agent listens.
   */
  acpReady?: boolean;
  /** Pod containers with a log, in start order (`["skill-loader", "agent"]`). */
  containers: string[];
  startedAt?: string;
  completedAt?: string;
  usage?: AgentRunUsage;
  logSource?: AgentRunLogSource;
  /**
   * The messages of this agent run's live session so far, while it runs or
   * waits for a decision. Absent when the backend relays none.
   */
  liveMessages?: StageMessage[];
  /** Why it failed (`runFailureReason`); only for a failed agent run. */
  failureReason?: string;
  /**
   * Why it has not started (`waitingReason`), such as its sandbox pod not
   * running yet; only while it is Pending.
   */
  waitingReason?: string;
  /** The verdict on the tree it pushed (`runVerification`); absent until the run ends. */
  verification?: AgentRunVerification;
}

/**
 * Containers of an AgentRun pod with a log, in start order: the init
 * container that assembles the skills, then the harness with goose
 * (agentic-controller `internal/controller/agentrun_controller.go`).
 */
export const AGENT_RUN_CONTAINERS = ["skill-loader", "agent"] as const;

/**
 * The AgentRun behind an agent test run, for the agent run views (transcript,
 * logs). A test run is an AgentRun started directly: its id is the AgentRun
 * `metadata.name` (`toAgentTestRun`), so the name-based reads serve it as
 * they serve a stage's. It belongs to no plan run, so `runId` and `stageId`
 * are empty; the pod name, usage and log source are not known from the test
 * run (the views read the log source from the log itself).
 */
export const testRunAgentRun = (run: AgentTestRun): StageAgentRun => ({
  name: run.id,
  runId: "",
  stageId: "",
  ...(run.application != null ? { application: run.application } : {}),
  phase: run.phase,
  containers: [...AGENT_RUN_CONTAINERS],
  ...(run.startedAt != null ? { startedAt: run.startedAt } : {}),
});

/**
 * The agent runs of one stage, in the order given (the list endpoint answers
 * stage order, then the run's application order).
 */
export const stageAgentRunsOf = (
  agentRuns: readonly StageAgentRun[],
  stageId: EntityId
): StageAgentRun[] =>
  agentRuns.filter((agentRun) => agentRun.stageId === stageId);

const earliest = (times: (string | undefined)[]) =>
  times.filter((time): time is string => !!time).sort()[0];

const latest = (times: (string | undefined)[]) =>
  times
    .filter((time): time is string => !!time)
    .sort()
    .pop();

/**
 * True for an application's part of a stage that runs or can still run: a
 * Pending part of a workflow run that has ended never runs.
 */
const isRunningPart = (part: StageApplicationStatus) =>
  part.status !== "Pending" || !part.runEnded;

/**
 * How many applications run a stage, or can still run it: the run's
 * applications (`applicationCount`) less those whose own run ended before
 * the stage. All of them when the stage does not tell its applications
 * apart.
 */
export const stageApplicationCount = (
  stage: Pick<StageRun, "applicationStatuses">,
  applicationCount: number
): number =>
  stage.applicationStatuses?.filter(isRunningPart).length ?? applicationCount;

/**
 * One application's part of a stage (`StageRun.applicationStatuses`), if
 * the stage tells its applications apart.
 */
export const stageApplicationStatusOf = (
  stage: Pick<StageRun, "applicationStatuses">,
  applicationId: number | undefined
): StageApplicationStatus | undefined =>
  applicationId != null
    ? stage.applicationStatuses?.find(
        (part) => part.applicationId === applicationId
      )
    : undefined;

/**
 * A plan run with what its stage agent runs tell and its workflow runs do
 * not: each stage's times (the earliest start; the latest end once the
 * stage ended and the agent run of every application that ran it ended)
 * and a failed stage's reason (its first failed agent run's).
 * What the plan run has is kept. The agent runs are read apart from the
 * plan run, so the run shows while they load and when they cannot be read.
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
          const runs = stageAgentRunsOf(agentRuns, stage.stageId);
          const startedAt =
            stage.startedAt ?? earliest(runs.map((run) => run.startedAt));
          // The latest end only once the agent run of every application
          // that ran the stage is read and has ended: one left out (the Hub
          // no longer has it) or without an end would make it early. An
          // application whose run ended before the stage has none.
          const completedAt =
            stage.completedAt ??
            (isTerminalRunPhase(stage.status) &&
            runs.length >=
              stageApplicationCount(stage, planRun.applications.length) &&
            runs.every((run) => run.completedAt != null)
              ? latest(runs.map((run) => run.completedAt))
              : undefined);
          const output =
            stage.output ??
            (stage.status === "Failed"
              ? runs.find((run) => run.phase === "Failed")?.failureReason
              : undefined);
          return {
            ...stage,
            ...(startedAt != null ? { startedAt } : {}),
            ...(completedAt != null ? { completedAt } : {}),
            ...(output != null ? { output } : {}),
          };
        }),
      };

/**
 * A plan run as one of its applications lives it, for that application's
 * Migration tab: the application's own run status (`runPhase`) and its
 * part of each stage (`StageRun.applicationStatuses`), with no stage's
 * output (the first failed application's reason), and the reasons of the
 * application's own run. Each application has its own workflow run: one
 * that failed ends only its own run, and a stage decision posted from the
 * tab moves only that run.
 */
export const planRunForApplication = (
  planRun: PlanRun,
  applicationId: number,
  own: Pick<
    ApplicationMigrationView,
    "runPhase" | "waitingReason" | "heldReason" | "failureReason"
  >
): PlanRun => {
  const {
    waitingReason: _waiting,
    heldReason: _held,
    failureReason: _failure,
    ...shared
  } = planRun;
  return {
    ...shared,
    status: own.runPhase ?? planRun.status,
    ...(own.waitingReason != null ? { waitingReason: own.waitingReason } : {}),
    ...(own.heldReason != null ? { heldReason: own.heldReason } : {}),
    ...(own.failureReason != null ? { failureReason: own.failureReason } : {}),
    stageRuns: planRun.stageRuns.map(({ output: _output, ...stage }) => {
      const part = stageApplicationStatusOf(stage, applicationId);
      return part != null ? { ...stage, status: part.status } : stage;
    }),
  };
};

/**
 * One application's stages of its latest plan run (its migration view)
 * with what that application's agent runs tell and the view does not: an
 * ended stage's end and a failed stage's reason. A stage is matched to the
 * run's at the same position (both lists are in workflow order) when the
 * names agree, else by name, so two stages of one name stay apart. What
 * the view has is kept.
 */
export const withApplicationAgentRuns = (
  stages: readonly ApplicationMigrationStageExecution[],
  planRun: PlanRun | undefined,
  agentRuns: readonly StageAgentRun[],
  applicationId: number
): ApplicationMigrationStageExecution[] =>
  stages.map((stage, index) => {
    const agentRun = applicationStageAgentRun(
      stage,
      index,
      planRun,
      agentRuns,
      applicationId
    );
    if (agentRun == null) return stage;
    const completedAt =
      stage.completedAt ??
      (isTerminalRunPhase(stage.phase) ? agentRun.completedAt : undefined);
    const summary =
      stage.summary ??
      (stage.phase === "Failed" ? agentRun.failureReason : undefined);
    return {
      ...stage,
      ...(completedAt != null ? { completedAt } : {}),
      ...(summary != null ? { summary } : {}),
    };
  });

/**
 * One application's agent run of a stage of its migration view, the stage
 * at `index`: matched as in `withApplicationAgentRuns`.
 */
export const applicationStageAgentRun = (
  stage: ApplicationMigrationStageExecution,
  index: number,
  planRun: PlanRun | undefined,
  agentRuns: readonly StageAgentRun[],
  applicationId: number
): StageAgentRun | undefined => {
  const atIndex = planRun?.stageRuns[index];
  const stageRun =
    atIndex?.name === stage.stageName
      ? atIndex
      : planRun?.stageRuns.find(
          (candidate) => candidate.name === stage.stageName
        );
  return stageRun != null
    ? stageAgentRunFor(
        stageAgentRunsOf(agentRuns, stageRun.stageId),
        applicationId
      )
    : undefined;
};

/** The agent run of one application among a stage's agent runs. */
export const stageAgentRunFor = (
  stageAgentRuns: readonly StageAgentRun[],
  applicationId: number | undefined
): StageAgentRun | undefined =>
  applicationId != null
    ? stageAgentRuns.find(
        (agentRun) => agentRun.application?.id === applicationId
      )
    : undefined;

/**
 * The agent run a stage page shows when no application is chosen: the first
 * one waiting for a decision (AwaitingApproval), else the first Failed one,
 * else the first in the run's application order (`applications`; agent runs
 * of other applications, or without one, follow in list order).
 */
export const defaultStageAgentRun = (
  stageAgentRuns: readonly StageAgentRun[],
  applications: readonly HubRef[] = []
): StageAgentRun | undefined => {
  const position = (agentRun: StageAgentRun) => {
    const index = applications.findIndex(
      (application) => application.id === agentRun.application?.id
    );
    return index === -1 ? applications.length : index;
  };
  const ordered = stageAgentRuns
    .map((agentRun, order) => ({ agentRun, order }))
    .sort(
      (a, b) => position(a.agentRun) - position(b.agentRun) || a.order - b.order
    )
    .map(({ agentRun }) => agentRun);
  return (
    ordered.find((agentRun) => agentRun.phase === "AwaitingApproval") ??
    ordered.find((agentRun) => agentRun.phase === "Failed") ??
    ordered[0]
  );
};

/**
 * The applications whose part of a stage needs a person: in a stage that
 * waits for approval, those waiting; in a failed stage, those that failed.
 * A part counts when the application's own run reports it so
 * (`applicationStatuses`), which holds for an application whose agent run
 * is gone (deleted, or erased by a TTL), or when its agent run does. In the
 * run's application order; empty for any other stage status, or when
 * neither tells the applications apart.
 */
export const stageAttentionApplications = (
  stageAgentRuns: readonly StageAgentRun[],
  stageRun: Pick<StageRun, "status" | "applicationStatuses"> | undefined,
  applications: readonly HubRef[]
): HubRef[] => {
  const status = stageRun?.status;
  if (status !== "AwaitingApproval" && status !== "Failed") return [];
  return applications.filter(
    (application) =>
      stageApplicationStatusOf(stageRun ?? {}, application.id)?.status ===
        status ||
      stageAgentRuns.some(
        (agentRun) =>
          agentRun.phase === status &&
          agentRun.application?.id === application.id
      )
  );
};

/**
 * In a stage that failed for several applications, the one whose failure
 * reason the stage shows: the stage output is the first failed agent run's
 * reason. None when fewer than two failed or the output is another text.
 */
export const stageFailureApplication = (
  stageAgentRuns: readonly StageAgentRun[],
  output: string | undefined,
  attentionApplications: readonly HubRef[]
): HubRef | undefined => {
  if (attentionApplications.length < 2) return undefined;
  const shown = stageAgentRuns.find((agentRun) => agentRun.phase === "Failed");
  return shown?.failureReason != null && shown.failureReason === output
    ? attentionApplications.find(
        (application) => application.id === shown.application?.id
      )
    : undefined;
};

export type TranscriptToolCallStatus =
  | "pending"
  | "inProgress"
  | "completed"
  | "failed";

export type TranscriptPlanEntryStatus = "pending" | "inProgress" | "completed";

/** A file change a tool call made (ACP diff content; no `oldText` = new file). */
export interface TranscriptDiff {
  path: string;
  oldText?: string;
  newText: string;
}

/**
 * One entry of an agent run transcript, folded from ACP `session/update`
 * frames (streamed chunks become one message, tool call updates merge into
 * their call, each plan replaces the previous one). `at` is when the frame
 * was recorded.
 */
export type TranscriptEntry =
  | {
      kind: "message";
      id: string;
      at: string;
      /** `user` only for a human steer picked up mid-turn. */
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
      /** ACP tool kind (`read`, `edit`, `execute`, ...). */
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
  /** A runtime or harness notice ("Context compacted", the stage outcome). */
  | { kind: "status"; id: string; at: string; text: string }
  /** Recording was interrupted between `from` and `to`. */
  | { kind: "gap"; id: string; from: string; to: string };

export interface AgentRunTranscript {
  status: AgentRunRecordingStatus;
  skipReason?: string;
  entries: TranscriptEntry[];
}

/**
 * An incremental read of a recorded transcript (NDJSON `{t, frame}` and gap
 * lines). Offsets count lines, as on the `agentic-observability` Hub branch
 * (ADR 0024, `konveyor/agentic-controller` PR 353, proposed).
 */
export interface AgentRunTranscriptChunk {
  /** `X-Transcript-Status`. */
  status: AgentRunRecordingStatus;
  /** `X-Transcript-Skip-Reason`, when the run is skipped. */
  skipReason?: string;
  /** The complete lines read (each was ended by a newline), unparsed. */
  lines: string[];
  /** Pass back as `?offset=` to get only new lines. */
  nextOffset: number;
}

/** An incremental log read. Offsets count bytes, as on the `agentic-observability` Hub branch. */
export interface AgentRunLogChunk {
  container: string;
  source: AgentRunLogSource;
  /** Offset this chunk starts at. */
  offset: number;
  /** Pass back as `?offset=` to get only new text. */
  nextOffset: number;
  text: string;
  /** No more text will come: the run finished and its log is fully saved. */
  complete: boolean;
}
