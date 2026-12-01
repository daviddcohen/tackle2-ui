/**
 * Domain -> CRD for the execution plane, the inverse of `plans.ts`,
 * `plan-runs.ts`, `agent-runs.ts` and `application-migrations.ts`: for the
 * development mock and the test stubs, which hold domain data and answer in
 * the Hub's wire shapes, and the decoders of the writes those adapters
 * build. App code reads and writes through the read adapters and the
 * writers only.
 *
 * Each encoder writes what the Hub would hold, proposed fields included: a
 * plan run is one AgentWorkflowRun per application with the batch label
 * (`fromPlanRun`), its name the proposed `status.displayName`, and a stage
 * that awaits a decision is Running with the proposed `awaitingDecision`.
 */
import type * as Crd from "@app/api/agentic/contract";
import {
  ACP_READY_CONDITION,
  APPLICATION_LABEL,
  MANAGED_LABEL,
  READY_CONDITION,
  RUN_ENV,
  STAGE_LABEL,
  SUCCEEDED_CONDITION,
  VERIFICATION_REASONS,
  VERIFIED_CONDITION,
  WORKFLOW_READY_REASONS,
  WORKFLOW_RUN_LABEL,
  runHubCoordinates,
} from "@app/api/agentic/contract";
import type {
  ApplicationMigrationResource,
  MigrationPathResource,
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
  ProposedWorkflowRunStageStatus,
  ProposedWorkflowStage,
  RunUsage,
} from "@app/api/agentic/proposed";

import type { StageAgentRun } from "../observability";
import {
  AgentRunVerification,
  AgentTestRun,
  AgentTestRunRequest,
  ApplicationMigrationMap,
  HubRef,
  MigrationPlan,
  MigrationPlanRequest,
  PlanRun,
  RunStatus,
  StageMessage,
  StageRun,
} from "../types";

import { ApplicationNameIndex, toDisplayName, toEntityId } from "./common";
import { toEntityMetadata } from "./inverse";
import { PLAN_RUN_LABEL, WorkflowRunStart } from "./plan-runs";

/** A run status as the controller reports it: waiting is still Running. */
const toPhase = (status: RunStatus): Crd.AgentRunPhase =>
  status === "AwaitingApproval" ? "Running" : status;

const appEnv = (applicationId: number, targetBranch?: string) => [
  { name: RUN_ENV.APP_ID, value: String(applicationId) },
  ...(targetBranch
    ? [{ name: RUN_ENV.TARGET_BRANCH, value: targetBranch }]
    : []),
];

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name);

// -------------------------------------------------------------------- plans

/**
 * Migration plan -> AgentWorkflow: labelled Konveyor-managed (the Hub
 * labels the workflows it creates), the stage id as its name, the stage and
 * plan names and the description as the proposed fields, the exclusions on
 * every stage, readiness as the Ready condition.
 */
export const fromMigrationPlan = (plan: MigrationPlan): ProposedWorkflow => {
  const exclude = (plan.excludedSkills ?? []).map(({ id }) => ({ ref: id }));
  return {
    metadata: toEntityMetadata(plan, { [MANAGED_LABEL]: "true" }),
    spec: {
      displayName: plan.name,
      ...(plan.description ? { description: plan.description } : {}),
      stages: plan.stages.map(
        (stage): ProposedWorkflowStage => ({
          name: stage.id,
          displayName: stage.name,
          agentRef: stage.agent.id,
          ...(stage.instructions ? { instructions: stage.instructions } : {}),
          ...(stage.requiresApproval ? { execution: { mode: "approve" } } : {}),
          ...(exclude.length > 0 ? { skills: { exclude } } : {}),
        })
      ),
    },
    ...(plan.readiness != null
      ? {
          status: {
            conditions: [
              {
                type: READY_CONDITION,
                status: plan.readiness.ready ? "True" : "False",
                reason: plan.readiness.ready
                  ? WORKFLOW_READY_REASONS.allAgentsReady
                  : WORKFLOW_READY_REASONS.agentsNotReady,
                ...(plan.readiness.message
                  ? { message: plan.readiness.message }
                  : {}),
              },
            ],
          },
        }
      : {}),
  };
};

/** AgentWorkflow (a create or the spec of an update) -> the plan request. */
export const toMigrationPlanRequestOf = (
  workflow: Pick<ProposedWorkflow, "metadata" | "spec">
): MigrationPlanRequest => {
  const { stages = [] } = workflow.spec;
  const excluded = [
    ...new Set(
      stages.flatMap(({ skills }) => (skills?.exclude ?? []).map((s) => s.ref))
    ),
  ];
  return {
    name: toDisplayName(workflow.metadata, workflow.spec),
    description: workflow.spec.description ?? "",
    stages: stages.map((stage) => ({
      id: stage.name,
      name: stage.displayName ?? stage.name,
      agent: { id: stage.agentRef },
      instructions: stage.instructions ?? "",
      requiresApproval: stage.execution?.mode === "approve",
    })),
    ...(excluded.length > 0
      ? { excludedSkills: excluded.map((id) => ({ id })) }
      : {}),
  };
};

/**
 * The migration paths of some plans, as the Hub lists them: one per plan
 * path, with the plan's applications (the domain keeps them per plan, not
 * per path), in archetype then target profile order.
 */
export const fromMigrationPaths = (
  plans: readonly MigrationPlan[]
): MigrationPathResource[] =>
  plans
    .flatMap((plan) =>
      (plan.migrationPaths ?? []).map(
        (path): MigrationPathResource => ({
          archetype: { ...path.archetype },
          targetProfile: { ...path.targetProfile },
          workflow: plan.id,
          applications: (plan.applicationImpact?.applications ?? []).map(
            (application) => ({ ...application })
          ),
        })
      )
    )
    .sort(
      (a, b) =>
        byName(a.archetype, b.archetype) ||
        byName(a.targetProfile, b.targetProfile)
    );

// ---------------------------------------------------------------- plan runs

/** How one application's workflow run tells a plan run's story. */
export interface PlanRunEncoding {
  /** Default: `{run id}-{application id}`. */
  workflowRunName?: (application: HubRef, index: number) => string;
  /**
   * The application's own status and times for a stage. Default: its part
   * of the stage (`applicationStatuses`), else the stage's (every
   * application is where the run is).
   */
  stageOf?: (
    stage: StageRun,
    index: number
  ) => Pick<StageRun, "status" | "startedAt" | "completedAt">;
  /** The stage AgentRun of one application; absent: none (not started). */
  agentRunName?: (
    stage: StageRun,
    application: HubRef,
    index: number
  ) => string | undefined;
  /** The stage's session messages, carried by the first application. */
  sessionMessages?: (stage: StageRun) => StageMessage[] | undefined;
}

const toCommits = (
  stage: StageRun,
  application: HubRef,
  index: number
): ProposedWorkflowRunStageStatus["commits"] =>
  stage.commits
    ?.filter((commit) =>
      commit.application != null
        ? commit.application.id === application.id
        : index === 0
    )
    .map(({ hash, message, url }) => ({
      hash,
      message,
      ...(url ? { url } : {}),
    }));

/** One application's part of a stage, when the stage tells them apart. */
const partOf = (stage: StageRun, application: HubRef | undefined) =>
  stage.applicationStatuses?.find(
    (part) => part.applicationId === application?.id
  );

/**
 * One application's own workflow run status: the run's, unless its parts
 * of the stages say its own run has ended (then Failed when one of them
 * failed, else Succeeded).
 */
const applicationRunStatus = (run: PlanRun, application: HubRef): RunStatus => {
  const parts = run.stageRuns.flatMap((stage) => {
    const part = partOf(stage, application);
    return part != null ? [part] : [];
  });
  if (!parts.some((part) => part.runEnded)) return run.status;
  return parts.some((part) => part.status === "Failed")
    ? "Failed"
    : "Succeeded";
};

/**
 * The Ready condition of one application's run that is held, or that failed
 * with no stage's reason (its plan deleted). A run whose stages carry an
 * application's own hold or failure (`StageApplicationStatus.heldReason`,
 * `failureReason`) holds or fails that way only the applications with
 * one; else the run's hold or failure reason is every run's. The reasons
 * written are nominal (every hold `WorkflowNotReady`, every own failure
 * `AgentRunDeleted`; the controller also holds with `AgentRunCreationFailed`
 * and fails with `InvalidParams`): the client reads only the message.
 */
const runConditions = (
  run: PlanRun,
  application: HubRef,
  status: RunStatus
): { conditions?: Crd.Condition[] } => {
  const ready = (reason: string, message: string) => ({
    conditions: [
      { type: READY_CONDITION, status: "False" as const, reason, message },
    ],
  });
  const holdsOwn = run.stageRuns.some((stage) =>
    stage.applicationStatuses?.some((part) => part.heldReason != null)
  );
  const held = holdsOwn
    ? run.stageRuns
        .map((stage) => partOf(stage, application)?.heldReason)
        .find((reason) => reason != null)
    : run.heldReason;
  if (held != null && status !== "Succeeded" && status !== "Failed") {
    return ready("WorkflowNotReady", held);
  }
  const failsOwn = run.stageRuns.some((stage) =>
    stage.applicationStatuses?.some((part) => part.failureReason != null)
  );
  if (failsOwn && status === "Failed") {
    const failure = run.stageRuns
      .map((stage) => partOf(stage, application)?.failureReason)
      .find((reason) => reason != null);
    return failure != null ? ready("AgentRunDeleted", failure) : {};
  }
  if (run.failureReason != null && status === "Failed") {
    return ready("WorkflowNotFound", run.failureReason);
  }
  return {};
};

/**
 * Plan run -> its AgentWorkflowRuns, one per application in order, each
 * labelled with the batch and its application. The first carries the
 * session messages; each its own commits (unattributed ones on the first)
 * and its application's `everyStage` skills (the first also those for no
 * application). The waiting reason is the Ready condition of runs that are
 * Pending with no start time; the held and failure reasons that of the runs
 * they apply to. A stage that tells its applications apart
 * (`applicationStatuses`) gives each its own part and run end.
 */
export const fromPlanRun = (
  run: PlanRun,
  {
    workflowRunName = (application) => `${run.id}-${application.id}`,
    stageOf = (stage, index) => {
      const part = partOf(stage, run.applications[index]);
      return part != null ? { ...stage, status: part.status } : stage;
    },
    agentRunName = () => undefined,
    sessionMessages = () => undefined,
  }: PlanRunEncoding = {}
): ProposedWorkflowRun[] =>
  run.applications.map((application, index) => {
    const pick = run.targetProfiles?.find(
      (entry) => entry.application.id === application.id
    );
    const exclude = (run.excludedSkills ?? []).map(({ id }) => ({ ref: id }));
    const skills =
      run.skills != null
        ? {
            stages: run.skills.stages,
            everyStage: run.skills.everyStage.filter((group) =>
              group.application != null
                ? group.application.id === application.id
                : index === 0
            ),
          }
        : undefined;
    return {
      metadata: {
        name: workflowRunName(application, index),
        labels: {
          [PLAN_RUN_LABEL]: run.id,
          [APPLICATION_LABEL]: String(application.id),
        },
        creationTimestamp: run.startedAt,
      },
      spec: {
        workflowRef: run.planId,
        env: appEnv(application.id, run.targetBranch),
        ...(run.targetProfiles != null
          ? {
              targetProfile:
                pick?.targetProfile != null ? { ...pick.targetProfile } : null,
              ...(pick?.archetype != null
                ? { archetype: { ...pick.archetype } }
                : {}),
            }
          : {}),
        ...(exclude.length > 0 ? { skills: { exclude } } : {}),
      },
      status: {
        ...(run.name !== run.id ? { displayName: run.name } : {}),
        phase: toPhase(applicationRunStatus(run, application)),
        // A run that waits on its plan is Pending, with no start time yet.
        ...(run.waitingReason != null
          ? {
              conditions: [
                {
                  type: READY_CONDITION,
                  status: "False" as const,
                  reason: "WorkflowNotReady",
                  message: run.waitingReason,
                },
              ],
            }
          : run.startedAt && !run.notStarted
            ? { startTime: run.startedAt }
            : {}),
        ...runConditions(
          run,
          application,
          applicationRunStatus(run, application)
        ),
        ...(run.completedAt != null ? { completionTime: run.completedAt } : {}),
        stages: run.stageRuns.map((stage): ProposedWorkflowRunStageStatus => {
          const part = stageOf(stage, index);
          const agentRun = agentRunName(stage, application, index);
          const messages = index === 0 ? sessionMessages(stage) : undefined;
          const commits = toCommits(stage, application, index);
          return {
            name: stage.stageId,
            displayName: stage.name,
            agentRef: stage.agent.id,
            ...(stage.instructions ? { instructions: stage.instructions } : {}),
            ...(stage.requiresApproval
              ? { execution: { mode: "approve" } }
              : {}),
            phase: toPhase(part.status),
            ...(agentRun != null ? { agentRunName: agentRun } : {}),
            ...(part.startedAt != null ? { startTime: part.startedAt } : {}),
            ...(part.completedAt != null
              ? { completionTime: part.completedAt }
              : {}),
            ...(part.status === "AwaitingApproval"
              ? {
                  awaitingDecision: {
                    since:
                      stage.awaitingSince ?? part.startedAt ?? run.startedAt,
                  },
                }
              : {}),
            ...(stage.approvedAt != null
              ? { approvedAt: stage.approvedAt }
              : {}),
            ...(commits != null ? { commits } : {}),
            ...(messages != null ? { sessionMessages: messages } : {}),
          };
        }),
        ...(skills != null ? { skills } : {}),
      },
    };
  });

/** A workflow run the UI created -> what it was started with. */
export const toWorkflowRunStartOf = (
  run: ProposedWorkflowRun
): WorkflowRunStart => {
  const { appId, targetBranch } = runHubCoordinates(run.spec.env);
  const params = Object.fromEntries(
    (run.spec.params ?? []).map(({ name, value }) => [name, String(value)])
  );
  const { targetProfile, archetype } = run.spec;
  return {
    planRunId:
      run.metadata.labels?.[PLAN_RUN_LABEL] ?? toEntityId(run.metadata),
    workflowRef: run.spec.workflowRef,
    applicationId: Number(
      run.metadata.labels?.[APPLICATION_LABEL] ?? appId ?? NaN
    ),
    targetBranch: targetBranch ?? "",
    ...(run.spec.gateway ? { gateway: run.spec.gateway } : {}),
    ...(Object.keys(params).length > 0 ? { params } : {}),
    ...(targetProfile !== undefined
      ? {
          targetProfile:
            targetProfile === null
              ? null
              : {
                  id: targetProfile.id,
                  ...(archetype != null ? { archetypeId: archetype.id } : {}),
                },
        }
      : {}),
    ...(run.spec.skills?.exclude?.length
      ? { excludedSkills: run.spec.skills.exclude.map(({ ref }) => ref) }
      : {}),
  };
};

// --------------------------------------------------------------- agent runs

/** The proposed typed usage of a domain usage. */
const toRunUsage = (usage: StageAgentRun["usage"]): RunUsage | undefined => {
  if (usage == null) return undefined;
  const { maxTurns: _maxTurns, cost, ...counts } = usage;
  return { ...counts, ...(cost != null ? { cost: String(cost) } : {}) };
};

/**
 * A verification -> the `Verified` condition the controller sets: True only
 * for a pass, Unknown when nothing was reported, and a reason the UI does
 * not know for `unknown`.
 */
const toVerifiedCondition = ({
  result,
}: AgentRunVerification): Crd.Condition => ({
  type: VERIFIED_CONDITION,
  status:
    result === "passed"
      ? "True"
      : result === "notReported" || result === "unknown"
        ? "Unknown"
        : "False",
  reason:
    result === "unknown"
      ? "VerificationNotKnown"
      : VERIFICATION_REASONS[result],
});

/**
 * The harness's termination record of a run: its stop reason and, unless
 * it reported none, its verification (a status the controller does not
 * know for `unknown`).
 */
const toTerminationData = (
  stopReason: string | undefined,
  verification: AgentRunVerification | undefined
): Crd.HarnessTerminationData | undefined => {
  const { result, reason, commit } = verification ?? {};
  const record =
    result != null && result !== "notReported"
      ? {
          status: result === "unknown" ? "notKnown" : result,
          ...(reason != null ? { reason } : {}),
          ...(commit != null ? { commit } : {}),
        }
      : undefined;
  if (stopReason == null && record == null) return undefined;
  return {
    ...(stopReason != null ? { stopReason } : {}),
    ...(record != null ? { verification: record } : {}),
  };
};

/**
 * Stage agent run -> its AgentRun, labelled with its workflow run
 * (`workflowRunName`) and stage, as the controller labels it. `acpReady`
 * is the `ACPReady` condition, with the controller's reasons; the failure
 * reason the harness's stop reason; the waiting reason the Succeeded
 * condition of a sandbox pod that does not run yet; the verification the
 * `Verified` condition and the harness's record.
 */
export const fromStageAgentRun = (
  run: StageAgentRun,
  {
    workflowRunName,
    agentRef = "",
  }: { workflowRunName: string; agentRef?: string }
): ProposedAgentRun => {
  const usage = toRunUsage(run.usage);
  const terminationData = toTerminationData(
    run.failureReason,
    run.verification
  );
  const conditions: Crd.Condition[] = [
    ...(run.acpReady != null
      ? [
          {
            type: ACP_READY_CONDITION,
            status: run.acpReady ? ("True" as const) : ("False" as const),
            reason: run.acpReady ? "Listening" : "NotListening",
          },
        ]
      : []),
    ...(run.waitingReason != null
      ? [
          {
            type: SUCCEEDED_CONDITION,
            status: "Unknown" as const,
            reason: "PodNotRunning",
            message: run.waitingReason,
          },
        ]
      : []),
    ...(run.verification != null
      ? [toVerifiedCondition(run.verification)]
      : []),
  ];
  return {
    metadata: {
      name: run.name,
      labels: {
        [WORKFLOW_RUN_LABEL]: workflowRunName,
        [STAGE_LABEL]: String(run.stageId),
        ...(run.application != null
          ? { [APPLICATION_LABEL]: String(run.application.id) }
          : {}),
      },
      ...(run.startedAt != null ? { creationTimestamp: run.startedAt } : {}),
    },
    spec: {
      agentRef,
      ...(run.application != null ? { env: appEnv(run.application.id) } : {}),
      ...(run.usage?.maxTurns != null
        ? { execution: { maxTurns: run.usage.maxTurns } }
        : {}),
    },
    status: {
      phase: toPhase(run.phase),
      ...(run.podName != null ? { sandboxName: run.podName } : {}),
      ...(run.startedAt != null ? { startTime: run.startedAt } : {}),
      ...(run.completedAt != null ? { completionTime: run.completedAt } : {}),
      ...(usage != null ? { usage } : {}),
      ...(terminationData != null ? { terminationData } : {}),
      ...(conditions.length > 0 ? { conditions } : {}),
    },
  };
};

/**
 * Agent test run -> its AgentRun: the run number as the proposed
 * `status.displayName` when the name is not the id, the added skills as the
 * proposed `spec.skillCards`, the target branch as env `TARGET_BRANCH`,
 * the failure reason as the harness's `stopReason`, the waiting reason
 * as the Succeeded condition of a Pending run with no start time, and the
 * verification as the `Verified` condition and the harness's record.
 */
export const fromAgentTestRun = (run: AgentTestRun): ProposedAgentRun => {
  // A run that waits on its Agent is Pending, with no start time yet.
  const conditions: Crd.Condition[] = [
    ...(run.waitingReason != null
      ? [
          {
            type: SUCCEEDED_CONDITION,
            status: "Unknown" as const,
            reason: "AgentNotReady",
            message: run.waitingReason,
          },
        ]
      : []),
    ...(run.verification != null
      ? [toVerifiedCondition(run.verification)]
      : []),
  ];
  const terminationData = toTerminationData(
    run.failureReason,
    run.verification
  );
  return {
    metadata: {
      name: run.id,
      ...(run.application != null
        ? { labels: { [APPLICATION_LABEL]: String(run.application.id) } }
        : {}),
      ...(run.createdAt != null ? { creationTimestamp: run.createdAt } : {}),
    },
    spec: {
      agentRef: run.agent.id,
      ...(run.task ? { instructions: run.task } : {}),
      ...(run.application != null
        ? { env: appEnv(run.application.id, run.targetBranch) }
        : {}),
      ...(run.addedSkills != null && run.addedSkills.length > 0
        ? { skillCards: run.addedSkills.map(({ id }) => ({ ref: id })) }
        : {}),
    },
    status: {
      ...(run.name !== run.id ? { displayName: run.name } : {}),
      phase: toPhase(run.phase),
      ...(run.waitingReason == null && run.startedAt != null
        ? { startTime: run.startedAt }
        : {}),
      ...(conditions.length > 0 ? { conditions } : {}),
      ...(terminationData != null ? { terminationData } : {}),
    },
  };
};

/** An AgentRun the UI created for a test run -> the request it came from. */
export const toAgentTestRunRequestOf = (
  run: ProposedAgentRun
): AgentTestRunRequest => {
  const { appId, targetBranch } = runHubCoordinates(run.spec.env);
  const params = Object.fromEntries(
    (run.spec.params ?? []).map(({ name, value }) => [name, String(value)])
  );
  return {
    agentId: run.spec.agentRef,
    applicationId: Number(
      run.metadata.labels?.[APPLICATION_LABEL] ?? appId ?? NaN
    ),
    task: run.spec.instructions ?? "",
    ...(run.spec.gateway ? { modelId: run.spec.gateway } : {}),
    ...(targetBranch ? { targetBranch } : {}),
    ...(Object.keys(params).length > 0 ? { params } : {}),
    ...(run.spec.skillCards?.length
      ? { addedSkills: run.spec.skillCards.map(({ ref }) => ({ id: ref })) }
      : {}),
  };
};

// ---------------------------------------------------- application migrations

/** Application migration views -> the Hub aggregate, in id order. */
export const fromApplicationMigrations = (
  views: ApplicationMigrationMap,
  applicationNames?: ApplicationNameIndex
): ApplicationMigrationResource[] =>
  Object.entries(views)
    .map(([key, view]) => {
      const id = Number(key);
      return {
        application: { id, name: applicationNames?.get(id) ?? `#${id}` },
        ...view,
      };
    })
    .sort((a, b) => a.application.id - b.application.id);
