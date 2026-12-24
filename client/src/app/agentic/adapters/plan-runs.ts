/** A plan run is one AgentWorkflowRun: one plan on one application. */
import dayjs from "dayjs";

import type * as Crd from "@app/api/agentic/contract";
import {
  APPLICATION_LABEL,
  RUN_ENV,
  isTerminalPhase,
  runHubCoordinates,
} from "@app/api/agentic/contract";
import type {
  HubNamedRef,
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
  ProposedWorkflowRunStageStatus,
  ProposedWorkflowStage,
} from "@app/api/agentic/proposed";

import type { StageAgentRun } from "../observability";
import { isTerminalRunPhase } from "../projection";
import {
  heldReason,
  planRunFailureReason,
  waitingReason,
} from "../run-outcome";
import {
  EntityRef,
  HubRef,
  IdRef,
  PlanRun,
  RunStatus,
  StageRun,
} from "../types";

import { toStageAgentRun } from "./agent-runs";
import {
  ApplicationNameIndex,
  NameIndex,
  toEntityRef,
  toResourceName,
  toRunApplication,
  toRunStatus,
} from "./common";
import type { ExecutionFields } from "./plans";

/**
 * The label that the runs of one start share. The controller does not
 * define one yet.
 */
export const START_LABEL = "konveyor.io/launch";

const stageStatusOf = (
  stage: ProposedWorkflowRunStageStatus,
  stageApproval: boolean
): RunStatus =>
  stageApproval &&
  stage.awaitingDecision != null &&
  !isTerminalPhase(stage.phase)
    ? "AwaitingApproval"
    : toRunStatus(stage.phase);

const runStatusOf = (
  run: ProposedWorkflowRun,
  stageApproval: boolean
): RunStatus =>
  !isTerminalPhase(run.status?.phase) &&
  (run.status?.stages ?? []).some(
    (stage) => stageStatusOf(stage, stageApproval) === "AwaitingApproval"
  )
    ? "AwaitingApproval"
    : toRunStatus(run.status?.phase);

export interface PlanRunContext {
  planNames?: NameIndex;
  agentNames?: NameIndex;
  applicationNames?: ApplicationNameIndex;
  /** For the stages of a run that has not started yet. */
  workflows?: ReadonlyMap<string, ProposedWorkflow>;
  stageApproval?: boolean;
}

const stagesOf = (
  run: ProposedWorkflowRun,
  workflows?: ReadonlyMap<string, ProposedWorkflow>
): (ProposedWorkflowRunStageStatus | ProposedWorkflowStage)[] =>
  run.status?.stages?.length
    ? run.status.stages
    : (workflows?.get(run.spec.workflowRef)?.spec.stages ?? []);

const isStageStatus = (
  stage: ProposedWorkflowRunStageStatus | ProposedWorkflowStage
): stage is ProposedWorkflowRunStageStatus => "phase" in stage;

/**
 * A stage that still runs or waits in a run that has ended, for example because
 * its plan was deleted, ends with the run.
 */
const toStageRun = (
  stage: ProposedWorkflowRunStageStatus | ProposedWorkflowStage,
  index: number,
  runStatus: RunStatus,
  {
    agentNames,
    stageApproval = false,
  }: Pick<PlanRunContext, "agentNames" | "stageApproval">
): StageRun => {
  const part = isStageStatus(stage) ? stage : undefined;
  const name = stage.displayName?.trim() || stage.name;
  const runEnded = isTerminalRunPhase(runStatus);
  const own = part != null ? stageStatusOf(part, stageApproval) : "Pending";
  const status =
    runEnded && own !== "Pending" && !isTerminalRunPhase(own) ? runStatus : own;
  return {
    stageId: stage.name,
    name,
    agent: toEntityRef(stage.agentRef ?? "", agentNames),
    instructions: stage.instructions ?? "",
    requiresApproval: stage.execution?.mode === "approve",
    asksQuestions: stage.execution?.askUser || undefined,
    order: index + 1,
    status,
    startedAt: part?.startTime,
    completedAt: part?.completionTime,
    approvedAt: part?.approvedAt,
    awaitingSince: stageApproval ? part?.awaitingDecision?.since : undefined,
    // Null is Go's empty list: the stage pushed nothing. Absent is unknown.
    commits:
      part?.commits === undefined
        ? undefined
        : (part.commits ?? []).map(({ hash, message, url }) => ({
            hash,
            message,
            url,
            stageName: name,
          })),
    starting:
      (status === "Pending" && part?.agentRunName != null && !runEnded) ||
      undefined,
    agentNeverStarted:
      (isTerminalRunPhase(status) && !part?.agentRunName) || undefined,
  };
};

const toRunExcludedSkills = (
  run: ProposedWorkflowRun
): EntityRef[] | undefined => {
  const refs = [
    ...new Set((run.spec.skills?.exclude ?? []).map(({ ref }) => ref)),
  ];
  return refs.length > 0
    ? refs
        .sort((a, b) => a.localeCompare(b))
        .map((ref) => ({ id: ref, name: ref }))
    : undefined;
};

const namedHubRef = ({ id, name }: HubNamedRef): HubRef => ({
  id,
  name: name ?? `#${id}`,
});

/**
 * Null means that the user chose no target profile, undefined that the run does
 * not say.
 */
const toRunTargetProfile = (
  run: ProposedWorkflowRun
): Pick<PlanRun, "targetProfile" | "archetype"> => {
  const { targetProfile, archetype } = run.spec;
  if (targetProfile === undefined) return {};
  if (targetProfile === null) return { targetProfile: null };
  return {
    targetProfile: namedHubRef(targetProfile),
    archetype: archetype != null ? namedHubRef(archetype) : undefined,
  };
};

export const toPlanRun = (
  run: ProposedWorkflowRun,
  context: PlanRunContext = {}
): PlanRun => {
  const status = runStatusOf(run, context.stageApproval ?? false);
  return {
    name: run.metadata.name ?? "",
    plan: toEntityRef(run.spec.workflowRef ?? "", context.planNames),
    application: toRunApplication(
      run.metadata,
      run.spec.env,
      context.applicationNames
    ),
    status,
    targetBranch: runHubCoordinates(run.spec.env).targetBranch || undefined,
    createdAt: run.metadata.creationTimestamp ?? "",
    startedAt: run.status?.startTime,
    completedAt: run.status?.completionTime,
    startLabel: run.metadata.labels?.[START_LABEL] || undefined,
    waitingReason: waitingReason(run.status),
    heldReason: heldReason(run.status),
    failureReason: planRunFailureReason(run.status),
    stageRuns: stagesOf(run, context.workflows).map((stage, index) =>
      toStageRun(stage, index, status, context)
    ),
    excludedSkills: toRunExcludedSkills(run),
    ...toRunTargetProfile(run),
    ...(run.spec.gateway ? { modelId: run.spec.gateway } : {}),
  };
};

export interface StageAgentRunsContext {
  applicationNames?: ApplicationNameIndex;
  gateways?: ReadonlyMap<string, Crd.Gateway>;
  agents?: ReadonlyMap<string, Crd.AgentResource>;
  stageApproval?: boolean;
}

/**
 * The controller stops updating a stage while its run is held or once its plan
 * is deleted. The end of the stage's agent run is then what happened.
 */
const agentRunPhaseOf = (
  stageStatus: RunStatus,
  agentRun: ProposedAgentRun
): RunStatus => {
  const own = agentRun.status?.phase;
  return (stageStatus === "Pending" || stageStatus === "Running") &&
    isTerminalPhase(own)
    ? toRunStatus(own)
    : stageStatus;
};

/**
 * A run that names no Gateway uses the only one of its Agent. The controller
 * does not write that choice back.
 */
const gatewayNameOf = (
  { spec }: ProposedAgentRun,
  agents: StageAgentRunsContext["agents"]
): string | undefined => {
  if (spec.gateway) return spec.gateway;
  const own = agents?.get(spec.agentRef)?.spec.gateways ?? [];
  return own.length === 1 ? own[0].ref : undefined;
};

export const toStageAgentRuns = (
  run: ProposedWorkflowRun,
  agentRuns: ReadonlyMap<string, ProposedAgentRun>,
  {
    applicationNames,
    gateways,
    agents,
    stageApproval = false,
  }: StageAgentRunsContext = {}
): StageAgentRun[] =>
  (run.status?.stages ?? []).flatMap((part) => {
    const agentRun =
      part.agentRunName != null ? agentRuns.get(part.agentRunName) : null;
    if (agentRun == null) return [];
    return [
      toStageAgentRun(agentRun, {
        applicationNames,
        runId: run.metadata.name ?? "",
        stageId: part.name,
        phase: agentRunPhaseOf(stageStatusOf(part, stageApproval), agentRun),
        gateway: gateways?.get(gatewayNameOf(agentRun, agents) ?? ""),
        liveMessages: part.sessionMessages,
      }),
    ];
  });

export interface WorkflowRunStart {
  workflowRef: string;
  applicationId: number;
  targetBranch: string;
  /** The value of `START_LABEL`. */
  startLabel?: string;
  /** Absent when the stage Agents settle their own. */
  gateway?: string;
  params?: Record<string, string>;
  excludedSkills?: readonly string[];
  /** Null sends "no target profile"; undefined sends nothing. */
  targetProfile?: IdRef<number> | null;
  /** Only sent with a target profile. */
  archetype?: IdRef<number>;
}

/** The server keeps 58 characters of `generateName` and adds 5 random ones. */
const GENERATE_NAME_MAX_LENGTH = 58;

/**
 * The plan's name and a dash. A name that starts with a digit gets `run-`
 * first.
 */
export const planRunNamePrefix = (workflowRef: string): string => {
  const plan = toResourceName(workflowRef);
  const lead = plan === "" || /^[0-9]/.test(plan) ? "run-" : "";
  const kept = toResourceName(plan, GENERATE_NAME_MAX_LENGTH - lead.length - 1);
  return kept === "" ? "run-" : `${lead}${kept}-`;
};

export interface RunCreation {
  name: string;
  createdAt?: string;
  startedAt?: string;
}

const compareText = (a = "", b = "") => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Orders runs by when they were created. The Hub keeps whole seconds, so the
 * start time and then the name decide between two runs of the same second. All
 * Hub times are UTC in one format, so they compare as text.
 */
export const compareRunCreation = (a: RunCreation, b: RunCreation): number =>
  compareText(a.createdAt, b.createdAt) ||
  compareText(a.startedAt, b.startedAt) ||
  compareText(a.name, b.name);

export const latestRun = <T>(
  runs: readonly T[],
  creationOf: (run: T) => RunCreation
): T | undefined =>
  runs.reduce<T | undefined>(
    (latest, run) =>
      latest == null ||
      compareRunCreation(creationOf(run), creationOf(latest)) > 0
        ? run
        : latest,
    undefined
  );

export const workflowRunCreation = (run: ProposedWorkflowRun): RunCreation => ({
  name: run.metadata.name ?? "",
  createdAt: run.metadata.creationTimestamp,
  startedAt: run.status?.startTime,
});

/** The migration harness needs both `APP_ID` and `TARGET_BRANCH`. */
export const toWorkflowRunCreate = (
  start: WorkflowRunStart,
  proposed: ExecutionFields = {}
): ProposedWorkflowRun => {
  const applicationRef = String(start.applicationId);
  const params = Object.entries(start.params ?? {}).map(([name, value]) => ({
    name,
    value,
  }));
  const exclude = (start.excludedSkills ?? []).map((ref) => ({ ref }));
  const targetProfile = proposed.targetProfiles
    ? start.targetProfile
    : undefined;
  return {
    metadata: {
      generateName: planRunNamePrefix(start.workflowRef),
      labels: {
        ...(start.startLabel != null && start.startLabel !== ""
          ? { [START_LABEL]: start.startLabel }
          : {}),
        [APPLICATION_LABEL]: applicationRef,
      },
    },
    spec: {
      workflowRef: start.workflowRef,
      gateway: start.gateway || undefined,
      params: params.length > 0 ? params : undefined,
      env: [
        { name: RUN_ENV.APP_ID, value: applicationRef },
        { name: RUN_ENV.TARGET_BRANCH, value: start.targetBranch },
      ],
      targetProfile: targetProfile && { id: targetProfile.id },
      archetype:
        targetProfile && start.archetype
          ? { id: start.archetype.id }
          : undefined,
      skills:
        proposed.exclusions && exclude.length > 0 ? { exclude } : undefined,
    },
  };
};

/** `<yyyymmdd>-<hhmmss>-<4 random characters>`, in UTC. */
export const newStartId = (
  now: Date = new Date(),
  random: () => number = Math.random
): string => {
  const suffix = Array.from({ length: 4 }, () =>
    Math.floor(random() * 36).toString(36)
  ).join("");
  return `${dayjs.utc(now).format("YYYYMMDD-HHmmss")}-${suffix}`;
};
