/**
 * Plan run (domain) <-> AgentWorkflowRuns (konveyor.io/v1alpha1,
 * `/hub/agentic/workflowruns`).
 *
 * The controller runs one AgentWorkflowRun per application. A plan run over
 * several applications is the batch of workflow runs that share the
 * `konveyor.io/planrun` label the UI sets when it starts them; its id is the
 * label value. A workflow run without the label (started outside the UI) is
 * a plan run on its own, whose id is its name. Batch statuses and times are
 * aggregated from the workflow runs (`aggregateStatus`). A stage's failure
 * reason and its times, when the workflow run does not carry them, come from
 * the stage's AgentRuns (`status.stages[].agentRunName`), read apart:
 * `toStageAgentRuns`, then `withStageAgentRuns`.
 */
import type * as Crd from "@app/api/agentic/contract";
import {
  APPLICATION_LABEL,
  RUN_ENV,
  isTerminalPhase,
  runHubCoordinates,
} from "@app/api/agentic/contract";
import type {
  MigrationPathResource,
  ProposedWorkflow,
  ProposedWorkflowRun,
  ProposedWorkflowRunStageStatus,
  ProposedWorkflowStage,
} from "@app/api/agentic/proposed";

import type { StageAgentRun } from "../observability";
import {
  heldReason,
  waitingReason,
  workflowRunFailureReason,
} from "../run-outcome";
import {
  ApplicationMigrationCommit,
  EntityId,
  EntityRef,
  HubRef,
  PlanRun,
  PlanRunTargetProfile,
  RunStatus,
  SkillsByStage,
  StageApplicationStatus,
  StageRun,
  StartApplicationMigrationsRequest,
} from "../types";

import { toStageAgentRun } from "./agent-runs";
import {
  ApplicationNameIndex,
  NameIndex,
  toEntityId,
  toEntityRef,
  toResourceName,
  toRunApplication,
} from "./common";
import type { ExecutionFields } from "./plans";

/**
 * Label the UI stamps on every AgentWorkflowRun of one plan run: the
 * plan run's id. The Hub keeps client labels on create.
 */
export const PLAN_RUN_LABEL = "konveyor.io/planrun";

/** The plan run a workflow run belongs to: its batch label, else its name. */
export const toPlanRunId = (run: { metadata: Crd.ObjectMeta }): EntityId =>
  run.metadata.labels?.[PLAN_RUN_LABEL] || toEntityId(run.metadata);

/**
 * Workflow runs grouped into plan runs, in the order the list has them:
 * batches by their first run, each batch's runs in list order.
 */
export const toPlanRunBatches = <T extends { metadata: Crd.ObjectMeta }>(
  runs: readonly T[]
): T[][] => {
  const batches = new Map<EntityId, T[]>();
  runs.forEach((run) => {
    const id = toPlanRunId(run);
    const batch = batches.get(id);
    if (batch != null) batch.push(run);
    else batches.set(id, [run]);
  });
  return [...batches.values()];
};

/**
 * The status of a batch, from the statuses of its parts: Awaiting approval
 * while one waits, Running while one works, then Failed when one failed,
 * Succeeded when all did, Pending when none started, else Running (some
 * finished, others not started yet). An empty batch is Pending.
 */
export const aggregateStatus = (statuses: readonly RunStatus[]): RunStatus => {
  if (statuses.length === 0) return "Pending";
  if (statuses.includes("AwaitingApproval")) return "AwaitingApproval";
  if (statuses.includes("Running")) return "Running";
  if (statuses.every((status) => status === "Pending")) return "Pending";
  if (statuses.some((status) => !isTerminalPhase(status))) return "Running";
  return statuses.includes("Failed") ? "Failed" : "Succeeded";
};

/**
 * One application's status for a stage: `AwaitingApproval` while its
 * workflow run's stage awaits a decision (the proposed `awaitingDecision`,
 * read only while `stageApproval` is on), else the controller phase.
 */
const stageStatusOf = (
  stage: ProposedWorkflowRunStageStatus,
  stageApproval: boolean
): RunStatus =>
  stageApproval &&
  stage.awaitingDecision != null &&
  !isTerminalPhase(stage.phase)
    ? "AwaitingApproval"
    : (stage.phase ?? "Pending");

const runStatusOf = (
  run: ProposedWorkflowRun,
  stageApproval: boolean
): RunStatus =>
  (run.status?.stages ?? []).some(
    (stage) => stageStatusOf(stage, stageApproval) === "AwaitingApproval"
  )
    ? "AwaitingApproval"
    : (run.status?.phase ?? "Pending");

const earliest = (times: (string | undefined)[]) =>
  times.filter((time): time is string => time != null && time !== "").sort()[0];

const latest = (times: (string | undefined)[]) =>
  times
    .filter((time): time is string => time != null && time !== "")
    .sort()
    .pop();

export interface PlanRunContext {
  planNames?: NameIndex;
  agentNames?: NameIndex;
  applicationNames?: ApplicationNameIndex;
  /** The workflows by name, for the stages of a run not started yet. */
  workflows?: ReadonlyMap<string, ProposedWorkflow>;
  /** Read `awaitingDecision` (`stageApproval`). */
  stageApproval?: boolean;
}

/** One stage of a batch: its status in each application's workflow run. */
interface BatchStage {
  name: string;
  /** The first application's snapshot of the stage. */
  snapshot: ProposedWorkflowRunStageStatus | ProposedWorkflowStage;
  /** Per workflow run of the batch, in batch order; absent: not reported. */
  parts: (ProposedWorkflowRunStageStatus | undefined)[];
}

const batchStages = (
  batch: readonly ProposedWorkflowRun[],
  workflows?: ReadonlyMap<string, ProposedWorkflow>
): BatchStage[] => {
  const reported = batch.find((run) => (run.status?.stages ?? []).length > 0);
  const snapshots: (ProposedWorkflowRunStageStatus | ProposedWorkflowStage)[] =
    reported?.status?.stages ??
    workflows?.get(batch[0]?.spec.workflowRef ?? "")?.spec.stages ??
    [];
  return snapshots.map((snapshot) => ({
    name: snapshot.name,
    snapshot,
    parts: batch.map((run) =>
      run.status?.stages?.find((stage) => stage.name === snapshot.name)
    ),
  }));
};

const toCommits = (
  stage: BatchStage,
  stageName: string,
  applications: (HubRef | undefined)[]
): ApplicationMigrationCommit[] | undefined => {
  const several = applications.length > 1;
  const commits = stage.parts.flatMap((part, index) =>
    (part?.commits ?? []).map((commit) => {
      const application = applications[index];
      return {
        hash: commit.hash,
        message: commit.message,
        stageName,
        ...(commit.url ? { url: commit.url } : {}),
        ...(several && application != null ? { application } : {}),
      };
    })
  );
  return stage.parts.some((part) => part?.commits != null)
    ? commits
    : undefined;
};

/** Why a started workflow run is held, and the stage it is held at. */
interface RunHold {
  stage: string;
  reason: string;
}

/**
 * The hold of a workflow run (`heldReason`), at its first stage that has
 * not succeeded: the stage the controller runs, or fails to create the
 * AgentRun of.
 */
const runHoldOf = (run: ProposedWorkflowRun): RunHold | undefined => {
  const reason = heldReason(run.status);
  const stage = run.status?.stages?.find(
    (part) => part.phase !== "Succeeded"
  )?.name;
  return reason != null && stage != null ? { stage, reason } : undefined;
};

/**
 * A batch stage (`BatchStage`) -> Stage run. Its status aggregates the
 * applications that ran it or still can: a part not started in a workflow
 * run that has ended never runs, so it does not keep the stage Running
 * (Pending only when no application ran it), and a part a run ended in
 * (its plan deleted mid-stage) ends with the run. `runStatuses`, `runsHeld`
 * and `runFailures` are per workflow run of the batch, in batch order.
 */
const toStageRun = (
  stage: BatchStage,
  index: number,
  applications: (HubRef | undefined)[],
  runStatuses: readonly RunStatus[],
  runsHeld: readonly (RunHold | undefined)[],
  runFailures: readonly (string | undefined)[],
  {
    agentNames,
    stageApproval = false,
  }: Pick<PlanRunContext, "agentNames" | "stageApproval">
): StageRun => {
  const { snapshot, parts } = stage;
  const name = snapshot.displayName?.trim() || stage.name;
  const runsEnded = runStatuses.map(isTerminalPhase);
  const statuses = parts.map((part, at): RunStatus => {
    const own = part != null ? stageStatusOf(part, stageApproval) : "Pending";
    return runsEnded[at] && own !== "Pending" && !isTerminalPhase(own)
      ? runStatuses[at]
      : own;
  });
  const live = statuses.filter(
    (status, at) => status !== "Pending" || !runsEnded[at]
  );
  const status = aggregateStatus(live.length > 0 ? live : statuses);
  const startedAt = earliest(parts.map((part) => part?.startTime));
  const completedAt = isTerminalPhase(status)
    ? latest(parts.map((part) => part?.completionTime))
    : undefined;
  const awaitingSince =
    status === "AwaitingApproval"
      ? earliest(
          parts.map((part, at) =>
            statuses[at] === "AwaitingApproval"
              ? part?.awaitingDecision?.since
              : undefined
          )
        )
      : undefined;
  const approvedAt = parts.find((part) => part?.approvedAt != null)?.approvedAt;
  const commits = toCommits(stage, name, applications);
  // The controller sets a part Pending with its AgentRun's name once it has
  // created the AgentRun, which then waits for its sandbox or its Agent.
  const starting =
    status === "Pending" &&
    parts.some(
      (part, at) =>
        part?.agentRunName != null &&
        statuses[at] === "Pending" &&
        !runsEnded[at]
    );
  // Each application's own part, once per application (its first run).
  const applicationStatuses = applications.flatMap(
    (application, at): StageApplicationStatus[] =>
      application != null &&
      applications.findIndex((other) => other?.id === application.id) === at
        ? [
            {
              applicationId: application.id,
              status: statuses[at],
              runEnded: runsEnded[at],
              ...(runsHeld[at]?.stage === stage.name &&
              !isTerminalPhase(statuses[at])
                ? { heldReason: runsHeld[at]?.reason }
                : {}),
              ...(statuses[at] === "Failed" && runFailures[at] != null
                ? { failureReason: runFailures[at] }
                : {}),
            },
          ]
        : []
  );
  return {
    stageId: stage.name,
    name,
    agent: toEntityRef(snapshot.agentRef ?? "", agentNames),
    instructions: snapshot.instructions ?? "",
    requiresApproval: snapshot.execution?.mode === "approve",
    order: index + 1,
    status,
    ...(startedAt != null ? { startedAt } : {}),
    ...(completedAt != null ? { completedAt } : {}),
    ...(approvedAt != null ? { approvedAt } : {}),
    ...(awaitingSince != null ? { awaitingSince } : {}),
    ...(commits != null ? { commits } : {}),
    ...(applicationStatuses.length > 0 ? { applicationStatuses } : {}),
    ...(starting ? { starting } : {}),
  };
};

/**
 * The run's skills snapshot (`runSkills`): the stage groups of its first
 * reporting workflow run and every application's own every-stage group.
 */
const toRunSkills = (
  batch: readonly ProposedWorkflowRun[]
): SkillsByStage | undefined => {
  const snapshots = batch.flatMap((run) =>
    run.status?.skills != null ? [run.status.skills] : []
  );
  if (snapshots.length === 0) return undefined;
  return {
    stages: snapshots[0].stages,
    everyStage: snapshots.flatMap((snapshot) => snapshot.everyStage),
  };
};

/**
 * The skills the run excluded on its own (`skillExclusions`), in name
 * order, named from the run's snapshot, which lists every skill it
 * excluded (else the SkillCard name).
 */
const toRunExcludedSkills = (
  batch: readonly ProposedWorkflowRun[],
  skills: SkillsByStage | undefined
): EntityRef[] | undefined => {
  const refs = [
    ...new Set(
      batch.flatMap((run) =>
        (run.spec.skills?.exclude ?? []).map(({ ref }) => ref)
      )
    ),
  ];
  if (refs.length === 0) return undefined;
  const snapshotNames = new Map(
    [
      ...(skills?.stages ?? []).flatMap((group) => group.skills),
      ...(skills?.everyStage ?? []).flatMap((group) => group.skills),
    ].map(({ skill }) => [skill.id, skill.name])
  );
  return refs
    .map((ref) => ({
      id: ref,
      name: snapshotNames.get(ref) ?? ref,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

const toTargetProfiles = (
  batch: readonly ProposedWorkflowRun[],
  applications: (HubRef | undefined)[]
): PlanRunTargetProfile[] | undefined => {
  if (batch.every((run) => run.spec.targetProfile === undefined)) {
    return undefined;
  }
  return batch.flatMap((run, index) => {
    const application = applications[index];
    if (application == null) return [];
    const { targetProfile, archetype } = run.spec;
    return [
      {
        application,
        targetProfile:
          targetProfile != null
            ? {
                id: targetProfile.id,
                name: targetProfile.name ?? `#${targetProfile.id}`,
              }
            : null,
        ...(targetProfile != null && archetype != null
          ? {
              archetype: {
                id: archetype.id,
                name: archetype.name ?? `#${archetype.id}`,
              },
            }
          : {}),
      },
    ];
  });
};

/**
 * A batch of AgentWorkflowRuns (`toPlanRunBatches`) -> Plan run. The name is
 * the proposed `status.displayName` the Hub gives the run
 * (`entityDescriptions`), else the batch id. Stages come from the
 * controller's snapshot (`status.stages`), or from the workflow while no
 * run has one; each stage aggregates its applications' statuses, starts at
 * the earliest and ends at the latest of them. Joined from `context` when
 * given: the plan and agent display names, application names (else `#id`),
 * the stage AgentRuns (failure reason, and times a stage status lacks) and
 * the workflows. Proposed and read leniently: stage times, `approvedAt` and
 * `commits`, `awaitingDecision` (only with `stageApproval`), the skills
 * snapshot, the run's own exclusions and its target profiles.
 */
export const toPlanRun = (
  batch: readonly ProposedWorkflowRun[],
  context: PlanRunContext = {}
): PlanRun => {
  const {
    planNames,
    applicationNames,
    workflows,
    stageApproval = false,
  } = context;
  const first = batch[0];
  const id = first != null ? toPlanRunId(first) : "";
  const runApplications = batch.map((run) =>
    toRunApplication(run.metadata, run.spec.env, applicationNames)
  );
  const applications = runApplications.filter(
    (application, index): application is HubRef =>
      application != null &&
      runApplications.findIndex((other) => other?.id === application.id) ===
        index
  );
  const plan = toEntityRef(first?.spec.workflowRef ?? "", planNames);
  const runStatuses = batch.map((run) => runStatusOf(run, stageApproval));
  const status = aggregateStatus(runStatuses);
  const skills = toRunSkills(batch);
  const excludedSkills = toRunExcludedSkills(batch, skills);
  const targetProfiles = toTargetProfiles(batch, runApplications);
  const completedAt = isTerminalPhase(status)
    ? latest(batch.map((run) => run.status?.completionTime))
    : undefined;
  const firstOf = (
    reasonOf: (run: ProposedWorkflowRun) => string | undefined
  ) => batch.map(reasonOf).find((reason) => reason != null);
  const waiting =
    status === "Pending"
      ? firstOf((run) => waitingReason(run.status))
      : undefined;
  const held = isTerminalPhase(status)
    ? undefined
    : firstOf((run) => heldReason(run.status));
  const runsHeld = batch.map(runHoldOf);
  const runFailures = batch.map((run) => workflowRunFailureReason(run.status));
  const failure =
    status === "Failed"
      ? firstOf((run) => workflowRunFailureReason(run.status))
      : undefined;
  const notStarted =
    !isTerminalPhase(status) && batch.every((run) => !run.status?.startTime);
  return {
    id,
    name:
      batch.map((run) => run.status?.displayName?.trim()).find(Boolean) ?? id,
    planId: plan.id,
    planName: plan.name,
    applications,
    status,
    targetBranch: runHubCoordinates(first?.spec.env).targetBranch ?? "",
    startedAt:
      earliest(
        batch.map(
          (run) => run.status?.startTime ?? run.metadata.creationTimestamp
        )
      ) ?? "",
    ...(completedAt != null ? { completedAt } : {}),
    ...(waiting != null ? { waitingReason: waiting } : {}),
    ...(held != null ? { heldReason: held } : {}),
    ...(failure != null ? { failureReason: failure } : {}),
    ...(notStarted ? { notStarted } : {}),
    stageRuns: batchStages(batch, workflows).map((stage, index) =>
      toStageRun(
        stage,
        index,
        runApplications,
        runStatuses,
        runsHeld,
        runFailures,
        context
      )
    ),
    ...(skills != null ? { skills } : {}),
    ...(excludedSkills != null ? { excludedSkills } : {}),
    ...(targetProfiles != null ? { targetProfiles } : {}),
  };
};

export interface StageAgentRunsContext {
  applicationNames?: ApplicationNameIndex;
  /** Gateways by name, for each run's context window and model. */
  gateways?: ReadonlyMap<string, Crd.Gateway>;
  /** Read `awaitingDecision` (`stageApproval`). */
  stageApproval?: boolean;
}

/**
 * One application's agent run phase for a stage: the stage status, which
 * mirrors the AgentRun and adds `AwaitingApproval`, except when the stage
 * is still Pending or Running while its AgentRun has ended. The
 * controller stops copying the AgentRun's phase while the run is held
 * (its plan is not Ready) and leaves the stage as it was when the plan is
 * deleted: the AgentRun's own end is then what happened.
 */
const agentRunPhaseOf = (
  stageStatus: RunStatus,
  agentRun: Crd.AgentRun
): RunStatus => {
  const own = agentRun.status?.phase;
  return (stageStatus === "Pending" || stageStatus === "Running") &&
    isTerminalPhase(own)
    ? (own as RunStatus)
    : stageStatus;
};

/**
 * The stage agent runs of a batch: per stage in order, per application in
 * batch order, one for each stage status that names an AgentRun found in
 * `agentRuns`. Each takes the application's status for the stage (with
 * `AwaitingApproval`; `agentRunPhaseOf`) and its session messages
 * (`sessionMessages`).
 */
export const toStageAgentRuns = (
  batch: readonly ProposedWorkflowRun[],
  agentRuns: ReadonlyMap<string, Crd.AgentRun>,
  {
    applicationNames,
    gateways,
    stageApproval = false,
  }: StageAgentRunsContext = {}
): StageAgentRun[] => {
  const runId = batch[0] != null ? toPlanRunId(batch[0]) : "";
  return batchStages(batch).flatMap((stage) =>
    stage.parts.flatMap((part) => {
      const agentRun =
        part?.agentRunName != null ? agentRuns.get(part.agentRunName) : null;
      if (part == null || agentRun == null) return [];
      const gateway =
        agentRun.spec.gateway != null
          ? gateways?.get(agentRun.spec.gateway)
          : undefined;
      return [
        toStageAgentRun(agentRun, {
          applicationNames,
          runId,
          stageId: stage.name,
          phase: agentRunPhaseOf(stageStatusOf(part, stageApproval), agentRun),
          ...(gateway != null ? { gateway } : {}),
          ...(part.sessionMessages != null
            ? { liveMessages: part.sessionMessages }
            : {}),
        }),
      ];
    })
  );
};

/** What one workflow run of a new plan run starts with. */
export interface WorkflowRunStart {
  /** The plan run id (`newPlanRunToken`), shared by the batch. */
  planRunId: EntityId;
  workflowRef: string;
  applicationId: number;
  targetBranch: string;
  gateway?: string;
  params?: Record<string, string>;
  /** The pick (`targetProfilePlans`): undefined none sent, null no profile. */
  targetProfile?: { id: number; archetypeId?: number } | null;
  /** SkillCard names the run excludes (`skillExclusions`). */
  excludedSkills?: readonly string[];
}

/**
 * A new plan run's id: the workflow's name (cut to 40 characters) and a
 * time-and-random suffix, so it is unique and, with `-{application id}`
 * after it, still a resource name.
 */
export const newPlanRunToken = (
  workflowRef: string,
  now: number = Date.now(),
  random: () => number = Math.random
): EntityId =>
  `${toResourceName(workflowRef, 40) || "run"}-${now.toString(36)}${Math.floor(
    random() * 1296
  )
    .toString(36)
    .padStart(2, "0")}`;

/**
 * The AgentWorkflowRun one application of a new plan run creates: named
 * `{plan run id}-{application id}`, labelled with the plan run id and the
 * application, with env `APP_ID` and `TARGET_BRANCH` (the migration harness
 * needs both) and, when given, `spec.gateway` and `spec.params` (a stage
 * Agent's own Gateway applies otherwise). The proposed `targetProfile`,
 * `archetype` and `skills.exclude` go only where `proposed` allows.
 */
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
  return {
    metadata: {
      name: `${start.planRunId}-${applicationRef}`,
      labels: {
        [PLAN_RUN_LABEL]: start.planRunId,
        [APPLICATION_LABEL]: applicationRef,
      },
    },
    spec: {
      workflowRef: start.workflowRef,
      ...(start.gateway ? { gateway: start.gateway } : {}),
      ...(params.length > 0 ? { params } : {}),
      env: [
        { name: RUN_ENV.APP_ID, value: applicationRef },
        { name: RUN_ENV.TARGET_BRANCH, value: start.targetBranch },
      ],
      ...(proposed.targetProfiles && start.targetProfile !== undefined
        ? start.targetProfile === null
          ? { targetProfile: null }
          : {
              targetProfile: { id: start.targetProfile.id },
              ...(start.targetProfile.archetypeId != null
                ? { archetype: { id: start.targetProfile.archetypeId } }
                : {}),
            }
        : {}),
      ...(proposed.exclusions && exclude.length > 0
        ? { skills: { exclude } }
        : {}),
    },
  };
};

/** Why a start cannot run one of its applications. */
export interface StartBlock {
  /** `noPlan`: no plan to run; `needsPick`: several, and no pick. */
  kind: "noPlan" | "needsPick";
  applicationId: number;
}

/** The applications a start runs on one plan, in request order. */
export interface PlanRunGroup {
  planId: EntityId;
  applications: Pick<WorkflowRunStart, "applicationId" | "targetProfile">[];
}

/**
 * The plan and target profile of each application of a start, grouped by
 * plan in the order the plans first appear (one plan run each). With
 * `migrationPaths` (`targetProfilePlans`): a picked target profile is
 * taken as it is (with "recommended" it decides the plan too); without a
 * pick, "single" takes the application's only path whose profile uses the
 * plan (none: no target profile) and "recommended" its only path with a
 * plan. Without `migrationPaths` a run sends no target profile and needs
 * "single". Blocked: an application with no plan to run, or several paths
 * and no pick.
 */
export const toPlanRunGroups = (
  request: StartApplicationMigrationsRequest,
  migrationPaths?: readonly MigrationPathResource[]
): { groups: PlanRunGroup[] } | { blocked: StartBlock } => {
  const picks = new Map(
    (request.targetProfiles ?? []).map(({ application, targetProfile }) => [
      application.id,
      targetProfile,
    ])
  );
  const groups = new Map<EntityId, PlanRunGroup>();
  for (const applicationId of request.applicationIds) {
    const paths = (migrationPaths ?? []).filter((path) =>
      path.applications.some(({ id }) => id === applicationId)
    );
    const pathOf = (profileId: number) =>
      paths.find((path) => path.targetProfile.id === profileId);
    const pick = picks.get(applicationId);
    const block = (kind: StartBlock["kind"]) => ({
      blocked: { kind, applicationId },
    });
    let planId: EntityId | undefined;
    let path: MigrationPathResource | null | undefined;
    if (request.planSelection === "single") {
      planId = request.planId;
      if (migrationPaths != null) {
        if (pick !== undefined) {
          path = pick === null ? null : (pathOf(pick.id) ?? null);
        } else {
          const using = paths.filter(({ workflow }) => workflow === planId);
          if (using.length > 1) return block("needsPick");
          path = using[0] ?? null;
        }
      }
    } else {
      if (pick != null) {
        path = pathOf(pick.id) ?? null;
      } else if (pick === undefined) {
        const runnable = paths.filter(({ workflow }) => workflow != null);
        if (runnable.length > 1) return block("needsPick");
        path = runnable[0] ?? null;
      }
      planId = path?.workflow;
    }
    if (planId == null || planId === "") return block("noPlan");
    const group = groups.get(planId) ?? { planId, applications: [] };
    groups.set(planId, group);
    group.applications.push({
      applicationId,
      ...(path !== undefined
        ? {
            targetProfile:
              path === null
                ? null
                : {
                    id: path.targetProfile.id,
                    archetypeId: path.archetype.id,
                  },
          }
        : {}),
    });
  }
  return { groups: [...groups.values()] };
};
