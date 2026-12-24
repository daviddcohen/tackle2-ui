/**
 * Reads an AgentRun resource as a stage's agent run or as an agent test run,
 * and writes a test run as an AgentRun.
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
import type {
  ProposedAgentRun,
  ProposedAgentRunStatus,
  RunUsage,
} from "@app/api/agentic/proposed";

import {
  AGENT_RUN_CONTAINERS,
  AgentRunLogSource,
  AgentRunUsage,
  StageAgentRun,
} from "../observability";
import {
  runFailureReason,
  runPush,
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
  toRunStatus,
} from "./common";

export interface StageAgentRunContext {
  runId: EntityId;
  stageId: EntityId;
  /**
   * The stage's phase in the workflow run, which can wait for approval while an
   * AgentRun cannot. Without it, the AgentRun's own phase counts.
   */
  phase?: RunStatus;
  /**
   * The Model that the run uses, for its name and the size of its context
   * window.
   */
  gateway?: Crd.Gateway;
  /**
   * Where the log was read from. Without it, the source is guessed from the
   * phase.
   */
  logSource?: AgentRunLogSource;
  applicationNames?: ApplicationNameIndex;
  liveMessages?: StageMessage[];
}

/** Drops undefined fields, so that a spread does not erase a reported value. */
const defined = (usage: AgentRunUsage): AgentRunUsage =>
  Object.fromEntries(
    Object.entries(usage).filter(([, value]) => value !== undefined)
  ) as AgentRunUsage;

/** A token count in which zero means "not reported". */
const tokens = (value: number | undefined) =>
  value != null && Number.isFinite(value) && value > 0 ? value : undefined;

const finite = (value: number | undefined) =>
  value != null && Number.isFinite(value) ? value : undefined;

const parseCost = (cost: string | undefined) => {
  if (cost == null || cost.trim() === "") return undefined;
  const value = Number(cost);
  return Number.isFinite(value) ? value : undefined;
};

/** The proposed `status.usage`, in which a zero count is a real reading. */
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

/** What the harness writes when the run ends. */
const fromTerminationUsage = (
  usage: NonNullable<
    NonNullable<ProposedAgentRunStatus["terminationData"]>["usage"]
  >
): AgentRunUsage =>
  defined({
    contextUsed: tokens(usage.contextUsed),
    contextSize: tokens(usage.contextSize),
    inputTokens: finite(usage.inputTokens),
    outputTokens: finite(usage.outputTokens),
    turnsUsed: finite(usage.turnsUsed),
    cost: tokens(usage.cost),
  });

/**
 * The usage of an AgentRun: the proposed `status.usage` if the Hub serves it,
 * else what the harness wrote at the end of the run. The Gateway fills in the
 * window size and the model name that the run did not report.
 */
const toAgentRunUsage = (
  run: ProposedAgentRun,
  { gateway }: Pick<StageAgentRunContext, "gateway"> = {}
): AgentRunUsage | undefined => {
  const typed = run.status?.usage;
  const termination = run.status?.terminationData?.usage;
  const reported =
    typed != null
      ? fromTypedUsage(typed)
      : termination != null
        ? fromTerminationUsage(termination)
        : {};
  const usage = { ...reported };
  if (usage.maxTurns == null && finite(run.spec.execution?.maxTurns) != null) {
    usage.maxTurns = run.spec.execution?.maxTurns;
  }
  if (usage.contextSize == null) {
    const window = tokens(gateway?.spec.model.contextWindow);
    if (window != null) usage.contextSize = window;
  }
  if (usage.model == null && gateway?.spec.model.name) {
    usage.model = gateway.spec.model.name;
  }
  return Object.keys(usage).length > 0 ? usage : undefined;
};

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
  const push = runPush(run);
  const phase = context.phase ?? toRunStatus(status?.phase);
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
    ...(status?.skills !== undefined ? { skills: status.skills } : {}),
    ...(logSource != null ? { logSource } : {}),
    ...(context.liveMessages != null
      ? { liveMessages: context.liveMessages }
      : {}),
    ...(failureReason != null ? { failureReason } : {}),
    ...(waiting != null ? { waitingReason: waiting } : {}),
    ...(verification != null ? { verification } : {}),
    ...(push != null ? { push } : {}),
  };
};

/**
 * Adds the usage of the live session to what the Hub reports.
 *
 * Compactions and the peak are left out, because the page sees only the model
 * calls since it connected. The model is left out too, because the session
 * gives its display name and not its id.
 */
export const withLiveUsage = (
  agentRun: StageAgentRun | undefined,
  live: AgentRunUsage | undefined
): StageAgentRun | undefined => {
  if (agentRun == null || live?.contextSize == null) return agentRun;
  const {
    compactions: _compactions,
    peakContextUsed: _peak,
    model: _model,
    ...session
  } = live;
  return {
    ...agentRun,
    usage: {
      ...session,
      ...agentRun.usage,
      // The agent works with this limit, not with the one that its Gateway
      // declares.
      contextSize: live.contextSize,
    },
  };
};

/** True for an AgentRun that was started on its own, not as a stage. */
export const isAgentTestRun = (run: Pick<Crd.AgentRun, "metadata">) =>
  run.metadata.labels?.[WORKFLOW_RUN_LABEL] == null;

/** Display names by resource name. */
export interface AgentTestRunNames {
  applications?: ApplicationNameIndex;
  agents?: NameIndex;
  skills?: NameIndex;
}

/** An AgentRun as an agent test run. Its id is the AgentRun's name. */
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
  const push = runPush(run);
  const acp = run.status?.conditions?.find(
    (condition) => condition.type === ACP_READY_CONDITION
  );
  return {
    id,
    agent: toEntityRef(run.spec.agentRef, names.agents),
    ...(application != null ? { application } : {}),
    task: run.spec.instructions ?? "",
    phase: toRunStatus(run.status?.phase),
    ...(startedAt != null ? { startedAt } : {}),
    ...(createdAt != null ? { createdAt } : {}),
    ...(addedSkills != null && addedSkills.length > 0 ? { addedSkills } : {}),
    ...(run.spec.gateway ? { modelId: run.spec.gateway } : {}),
    ...(targetBranch ? { targetBranch } : {}),
    ...(failureReason != null ? { failureReason } : {}),
    ...(waiting != null ? { waitingReason: waiting } : {}),
    ...(verification != null ? { verification } : {}),
    ...(push != null ? { push } : {}),
    ...(acp != null ? { acpReady: acp.status === "True" } : {}),
  };
};

/**
 * A name for a new test run: the start of the Agent's name, `-test-`, and a
 * suffix made of the time and a random part.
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

/** Tells the harness of a test run to push nothing (proposed). */
export const NO_PUSH_ENV = { name: "HARNESS_PUSH", value: "off" } as const;

export const isNoPushRun = (env: readonly Crd.EnvVar[] | undefined) =>
  env?.some(
    ({ name, value }) =>
      name === NO_PUSH_ENV.name && value === NO_PUSH_ENV.value
  ) ?? false;

/**
 * The AgentRun that a test run request creates. The Hub refuses unknown fields,
 * so the caller says whether the proposed `skillCards` and `NO_PUSH_ENV` may be
 * sent.
 */
export const toAgentRunCreate = (
  request: AgentTestRunRequest,
  name: string,
  {
    addedSkills = false,
    noPush = false,
  }: { addedSkills?: boolean; noPush?: boolean } = {}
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
      ...(request.modelId != null && request.modelId !== ""
        ? { gateway: request.modelId }
        : {}),
      ...(params.length > 0 ? { params } : {}),
      env: [
        { name: RUN_ENV.APP_ID, value: applicationRef },
        ...(noPush
          ? [NO_PUSH_ENV]
          : request.targetBranch
            ? [{ name: RUN_ENV.TARGET_BRANCH, value: request.targetBranch }]
            : []),
      ],
      ...(addedSkills && skillCards.length > 0 ? { skillCards } : {}),
    },
  };
};
