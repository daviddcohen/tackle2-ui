/**
 * AgentRun (konveyor.io/v1alpha1, `/hub/agentic/agentruns`) -> the stage
 * agent run the observability views show, and agent test run <-> AgentRun.
 *
 * A plan run stage is one AgentRun per application: each application's
 * AgentWorkflowRun names its stage's AgentRun in
 * `status.stages[].agentRunName`, and the AgentRun carries the application
 * (label `konveyor.io/application`, else env `APP_ID`). Usage comes from, in order:
 * 1. `status.usage`, the typed usage agentic-controller PR 282 proposes
 *    (`ProposedAgentRun`, not merged);
 * 2. `status.terminationData.usage`, what the harness writes at the end of
 *    the run today (merged: `turnsUsed`, `contextUsed`, `contextSize`, and a
 *    `cost` the harness never fills);
 * 3. live usage the caller folded from the transcript or the ACP session
 *    (`foldTranscript`), which is all there is while the run is live.
 * Values from 1 or 2 win; 3 fills what they leave out. The Gateway, when
 * given, fills the window size a run did not report, and names the model
 * unless 1 does (its id, over the plan ladder's display name in 3).
 */
import type * as Crd from "@app/api/agentic/contract";
import {
  ACP_READY_CONDITION,
  APPLICATION_LABEL,
  RUN_ENV,
  WORKFLOW_RUN_LABEL,
  isTerminalPhase,
  runHubCoordinates,
} from "@app/api/agentic/contract";
import type { ProposedAgentRun, RunUsage } from "@app/api/agentic/proposed";

import {
  AGENT_RUN_CONTAINERS,
  AgentRunLogSource,
  AgentRunUsage,
  StageAgentRun,
} from "../observability";
import {
  runFailureReason,
  runVerification,
  waitingReason,
} from "../run-outcome";
import {
  AgentTestRun,
  AgentTestRunRequest,
  EntityId,
  RunStatus,
  StageMessage,
} from "../types";

import {
  ApplicationNameIndex,
  NameIndex,
  toEntityId,
  toEntityRef,
  toResourceName,
  toRunApplication,
} from "./common";

/** Defined with the agent run type; kept here for the adapters' callers. */
export { AGENT_RUN_CONTAINERS };

export interface StageAgentRunContext {
  runId: EntityId;
  stageId: EntityId;
  /**
   * The stage phase from the workflow run (in the mock it can be
   * `AwaitingApproval`, which an AgentRun never is). Default: the AgentRun
   * phase.
   */
  phase?: RunStatus;
  /** The run's Gateway (`spec.gateway`), for `contextWindow` and model name. */
  gateway?: Crd.Gateway;
  /** Usage folded from the transcript or the live ACP session. */
  liveUsage?: AgentRunUsage;
  /** From the logs endpoint (`X-Log-Source`). Default: saved once the run ended. */
  logSource?: AgentRunLogSource;
  /** Hub application names, for `application.name` (else `#{id}`). */
  applicationNames?: ApplicationNameIndex;
  /** The session messages the backend relays for this agent run. */
  liveMessages?: StageMessage[];
}

/** Drops undefined fields, so a spread never erases a value. */
const defined = (usage: AgentRunUsage): AgentRunUsage =>
  Object.fromEntries(
    Object.entries(usage).filter(([, value]) => value !== undefined)
  ) as AgentRunUsage;

/** A context occupancy or size: a zero is "not reported", never a reading. */
const tokens = (value: number | undefined) =>
  value != null && Number.isFinite(value) && value > 0 ? value : undefined;

const finite = (value: number | undefined) =>
  value != null && Number.isFinite(value) ? value : undefined;

const parseCost = (cost: string | undefined) => {
  if (cost == null || cost.trim() === "") return undefined;
  const value = Number(cost);
  return Number.isFinite(value) ? value : undefined;
};

/** The proposed `status.usage`: every field optional, a reported zero count stays. */
const fromTypedUsage = (usage: RunUsage): AgentRunUsage =>
  defined({
    contextUsed: tokens(usage.contextUsed),
    contextSize: tokens(usage.contextSize),
    peakContextUsed: tokens(usage.peakContextUsed),
    compactions: finite(usage.compactions),
    inputTokens: finite(usage.inputTokens),
    outputTokens: finite(usage.outputTokens),
    turnsUsed: finite(usage.turnsUsed),
    cost: parseCost(usage.cost),
    currency: usage.currency || undefined,
    model: usage.model || undefined,
  });

/** Merged `terminationData.usage` (fields are omitempty: absent may be zero). */
const fromTerminationUsage = (
  usage: NonNullable<Crd.HarnessTerminationData["usage"]>
): AgentRunUsage =>
  defined({
    contextUsed: tokens(usage.contextUsed),
    contextSize: tokens(usage.contextSize),
    turnsUsed: finite(usage.turnsUsed),
    cost: tokens(usage.cost),
  });

/**
 * The usage of an AgentRun (see the module comment for the sources).
 * Undefined when nothing at all is reported.
 */
export const toAgentRunUsage = (
  run: ProposedAgentRun,
  {
    gateway,
    liveUsage,
  }: Pick<StageAgentRunContext, "gateway" | "liveUsage"> = {}
): AgentRunUsage | undefined => {
  const typed = run.status?.usage;
  const termination = run.status?.terminationData?.usage;
  const reported =
    typed != null
      ? fromTypedUsage(typed)
      : termination != null
        ? fromTerminationUsage(termination)
        : {};
  const usage = defined({
    ...defined(liveUsage ?? {}),
    ...reported,
  });
  if (usage.maxTurns == null && finite(run.spec.execution?.maxTurns) != null) {
    usage.maxTurns = run.spec.execution?.maxTurns;
  }
  if (usage.contextSize == null) {
    const window = tokens(gateway?.spec.model.contextWindow);
    if (window != null) usage.contextSize = window;
  }
  // The model id from the Gateway is known from the start, so it wins over
  // the plan ladder's display name, which arrives with the first rung: the
  // model never changes name mid-run. A run's own `status.usage.model` wins.
  if (reported.model == null && gateway?.spec.model.name) {
    usage.model = gateway.spec.model.name;
  }
  return Object.keys(usage).length > 0 ? usage : undefined;
};

/** AgentRun (+ optional Gateway and live usage) -> stage agent run. */
export const toStageAgentRun = (
  run: ProposedAgentRun,
  context: StageAgentRunContext
): StageAgentRun => {
  const { status } = run;
  const usage = toAgentRunUsage(run, context);
  const started = status?.startTime != null;
  const application = toRunApplication(
    run.metadata,
    run.spec.env,
    context.applicationNames
  );
  const failureReason = runFailureReason(run);
  const verification = runVerification(run);
  const phase = context.phase ?? status?.phase ?? "Pending";
  const waiting = phase === "Pending" ? waitingReason(status) : undefined;
  const acp = status?.conditions?.find(
    (condition) => condition.type === ACP_READY_CONDITION
  );
  const logSource =
    context.logSource ??
    (isTerminalPhase(status?.phase) ? "saved" : started ? "live" : undefined);
  return {
    name: toEntityId(run.metadata),
    runId: context.runId,
    stageId: context.stageId,
    ...(application != null ? { application } : {}),
    phase,
    ...(status?.sandboxName ? { podName: status.sandboxName } : {}),
    ...(acp != null ? { acpReady: acp.status === "True" } : {}),
    containers: [...AGENT_RUN_CONTAINERS],
    ...(status?.startTime != null ? { startedAt: status.startTime } : {}),
    ...(status?.completionTime != null
      ? { completedAt: status.completionTime }
      : {}),
    ...(usage != null ? { usage } : {}),
    ...(logSource != null ? { logSource } : {}),
    ...(context.liveMessages != null
      ? { liveMessages: context.liveMessages }
      : {}),
    ...(failureReason != null ? { failureReason } : {}),
    ...(waiting != null ? { waitingReason: waiting } : {}),
    ...(verification != null ? { verification } : {}),
  };
};

// ------------------------------------------------------------ test runs

/** True for an AgentRun started directly (not as a workflow stage). */
export const isAgentTestRun = (run: Pick<Crd.AgentRun, "metadata">) =>
  run.metadata.labels?.[WORKFLOW_RUN_LABEL] == null;

/** Display names an agent test run read joins, by resource name. */
export interface AgentTestRunNames {
  applications?: ApplicationNameIndex;
  agents?: NameIndex;
  skills?: NameIndex;
}

/**
 * AgentRun -> Agent test run. Its id is the AgentRun name; its name the
 * proposed `status.displayName` (`entityDescriptions`), else that name.
 * `application` is omitted when the run carries no application label or
 * `APP_ID`, `startedAt` until the run has started (`status.startTime`; a
 * run that failed validation before its pod never has one),
 * `addedSkills` unless the run has the proposed `spec.skillCards`
 * (`agentTestRunAddedSkills`), `targetBranch` without env `TARGET_BRANCH`,
 * `failureReason` unless the run failed and says why, and `verification`
 * until the run has a `Verified` condition.
 */
export const toAgentTestRun = (
  run: ProposedAgentRun,
  names: AgentTestRunNames = {}
): AgentTestRun => {
  const id = toEntityId(run.metadata);
  const application = toRunApplication(
    run.metadata,
    run.spec.env,
    names.applications
  );
  const startedAt = run.status?.startTime;
  const createdAt = run.metadata.creationTimestamp;
  const addedSkills = run.spec.skillCards?.map(({ ref }) =>
    toEntityRef(ref, names.skills)
  );
  const { targetBranch } = runHubCoordinates(run.spec.env);
  const failureReason = runFailureReason(run);
  const waiting = waitingReason(run.status);
  const verification = runVerification(run);
  return {
    id,
    name: run.status?.displayName?.trim() || id,
    agent: toEntityRef(run.spec.agentRef, names.agents),
    ...(application != null ? { application } : {}),
    task: run.spec.instructions ?? "",
    phase: run.status?.phase ?? "Pending",
    ...(startedAt != null ? { startedAt } : {}),
    ...(createdAt != null ? { createdAt } : {}),
    ...(addedSkills != null && addedSkills.length > 0 ? { addedSkills } : {}),
    ...(targetBranch ? { targetBranch } : {}),
    ...(failureReason != null ? { failureReason } : {}),
    ...(waiting != null ? { waitingReason: waiting } : {}),
    ...(verification != null ? { verification } : {}),
  };
};

/**
 * A new test run's AgentRun name: the Agent's name (cut to 40 characters),
 * `-test-` and a time-and-random suffix.
 */
export const newTestRunName = (
  agentId: EntityId,
  now: number = Date.now(),
  random: () => number = Math.random
): string =>
  `${toResourceName(agentId, 40) || "agent"}-test-${now.toString(
    36
  )}${Math.floor(random() * 1296)
    .toString(36)
    .padStart(2, "0")}`;

/**
 * Agent test run request -> the AgentRun it creates, named `name`
 * (`newTestRunName`) and labelled with the application. `task` becomes
 * `spec.instructions`; `modelId` `spec.gateway`, `params` `spec.params` and
 * env `APP_ID` and `TARGET_BRANCH` carry the rest, each omitted when the
 * request leaves it out. `addedSkills` becomes the proposed
 * `spec.skillCards` only with `addedSkills` (`agentTestRunAddedSkills`).
 */
export const toAgentRunCreate = (
  request: AgentTestRunRequest,
  name: string,
  { addedSkills = false }: { addedSkills?: boolean } = {}
): ProposedAgentRun => {
  const applicationRef = String(request.applicationId);
  const params = Object.entries(request.params ?? {}).map(([param, value]) => ({
    name: param,
    value,
  }));
  const skillCards = (request.addedSkills ?? []).map(({ id }) => ({
    ref: id,
  }));
  return {
    metadata: { name, labels: { [APPLICATION_LABEL]: applicationRef } },
    spec: {
      agentRef: request.agentId,
      instructions: request.task,
      ...(request.modelId ? { gateway: request.modelId } : {}),
      ...(params.length > 0 ? { params } : {}),
      env: [
        { name: RUN_ENV.APP_ID, value: applicationRef },
        ...(request.targetBranch
          ? [{ name: RUN_ENV.TARGET_BRANCH, value: request.targetBranch }]
          : []),
      ],
      ...(addedSkills && skillCards.length > 0 ? { skillCards } : {}),
    },
  };
};
