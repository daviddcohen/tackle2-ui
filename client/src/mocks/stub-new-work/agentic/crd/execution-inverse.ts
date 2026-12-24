/**
 * Domain -> CRD for the execution plane, the inverse of `plans.ts`,
 * `plan-runs.ts`, `agent-runs.ts` and `application-migrations.ts` in
 * `@app/agentic/adapters`: for the development mock and the test stubs,
 * which hold domain data and answer in the Hub's wire shapes, and the
 * decoders of the writes those adapters build. App code reads and writes
 * through the read adapters and the writers only.
 *
 * Each encoder writes what the Hub would hold, proposed fields included: a
 * plan run is one AgentWorkflowRun with its start and application labels
 * (`fromPlanRun`), and a stage that awaits a decision is Running with the
 * proposed `awaitingDecision`.
 */
import {
  AgentRunVerification,
  AgentTestRun,
  AgentTestRunRequest,
  ApplicationMigrationMap,
  MigrationPlan,
  MigrationPlanRequest,
  PlanRun,
  RunStatus,
  StageAgentRun,
  StageMessage,
  StageRun,
  StageSkill,
} from "@app/agentic";
import {
  ApplicationNameIndex,
  START_LABEL,
  WorkflowRunStart,
  toDisplayName,
} from "@app/agentic/adapters";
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
  WORKFLOW_RUN_REASONS,
  runHubCoordinates,
} from "@app/api/agentic/contract";
import type {
  AgentRunSkill,
  ApplicationMigrationResource,
  MigrationPathResource,
  ProposedAgentRun,
  ProposedRunPhase,
  ProposedWorkflow,
  ProposedWorkflowRun,
  ProposedWorkflowRunStageStatus,
  ProposedWorkflowStage,
  RunUsage,
  WorkflowRunSkillCard,
} from "@app/api/agentic/proposed";

import { toEntityMetadata } from "./inverse";

/** The UI's `Canceled` as the controller spells it (`toRunStatus`). */
const toSpelledPhase = <T extends RunStatus>(status: T) =>
  (status === "Canceled" ? "Cancelled" : status) as
    Exclude<T, "Canceled"> | "Cancelled";

/** A run status as the controller reports it: waiting is still Running. */
export const toPhase = (status: RunStatus): ProposedRunPhase =>
  status === "AwaitingApproval" ? "Running" : toSpelledPhase(status);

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
      stages: plan.stages.map((stage): ProposedWorkflowStage => ({
        name: stage.id,
        displayName: stage.name,
        agentRef: stage.agent.id,
        ...(stage.instructions ? { instructions: stage.instructions } : {}),
        ...(stage.requiresApproval ? { execution: { mode: "approve" } } : {}),
        ...(exclude.length > 0 ? { skills: { exclude } } : {}),
      })),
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
 * The migration paths of some plans, as the proposed `migrationpaths` route
 * lists them: one per plan path, with the plan's applications (the domain
 * keeps them per plan, not per path), in archetype then target profile order.
 */
export const fromMigrationPaths = (
  plans: readonly MigrationPlan[]
): MigrationPathResource[] =>
  plans
    .flatMap((plan) =>
      (plan.migrationPaths ?? []).map((path): MigrationPathResource => ({
        archetype: { ...path.archetype },
        targetProfile: { ...path.targetProfile },
        workflow: plan.id,
        applications: (plan.applicationImpact?.applications ?? []).map(
          (application) => ({ ...application })
        ),
      }))
    )
    .sort(
      (a, b) =>
        byName(a.archetype, b.archetype) ||
        byName(a.targetProfile, b.targetProfile)
    );

// ---------------------------------------------------------------- plan runs

/** What the domain does not say about a plan run's workflow run. */
export interface PlanRunEncoding {
  /**
   * The stage's AgentRun; absent: none. Default: the controller's
   * `{workflow run name}-{stage id}` once the stage started (not Pending,
   * or Pending and `starting`).
   */
  agentRunName?: (stage: StageRun) => string | undefined;
  /** The stage's live session messages. Default: none. */
  sessionMessages?: (stage: StageRun) => StageMessage[] | undefined;
}

const defaultAgentRunName = (run: PlanRun) => (stage: StageRun) =>
  stage.status !== "Pending" || stage.starting
    ? `${run.name}-${stage.stageId}`
    : undefined;

/**
 * The Ready condition that tells why a plan run waits, is held
 * or failed, as the controller sets it: WorkflowNotReady while it waits for
 * its plan or is held, WorkflowNotFound when it failed before it had
 * stages, StageFailed when one of its stages failed, else a run-level
 * failure (written AgentRunDeleted; the controller also fails with
 * InvalidParams, and holds with AgentRunCreationFailed: the client reads
 * only the message).
 */
const reasonConditions = (run: PlanRun): Crd.Condition[] | undefined => {
  const ready = (reason: string, message: string): Crd.Condition[] => [
    { type: READY_CONDITION, status: "False", reason, message },
  ];
  const { waitingReason, heldReason, failureReason, stageRuns } = run;
  if (waitingReason != null) {
    return ready(WORKFLOW_RUN_REASONS.workflowNotReady, waitingReason);
  }
  if (heldReason != null) {
    return ready(WORKFLOW_RUN_REASONS.workflowNotReady, heldReason);
  }
  if (failureReason != null) {
    return ready(
      stageRuns.length === 0
        ? WORKFLOW_RUN_REASONS.workflowNotFound
        : stageRuns.some((stage) => stage.status === "Failed")
          ? WORKFLOW_RUN_REASONS.stageFailed
          : WORKFLOW_RUN_REASONS.agentRunDeleted,
      failureReason
    );
  }
  return undefined;
};

/**
 * A stage group's skills of a run -> what its AgentRun reports
 * (`status.skills`): the ones its Agent brings, by name (a test run's
 * added ones are its `spec.skillCards`).
 */
export const toAgentRunSkills = (
  skills: readonly StageSkill[]
): AgentRunSkill[] =>
  skills
    .map(({ skill, loadPolicy, from, excluded }) => ({
      name: skill.id,
      type: loadPolicy,
      from: from.flatMap((origin): AgentRunSkill["from"] =>
        origin.kind === "agent"
          ? [{ kind: "agent" }]
          : origin.kind === "collection"
            ? [{ kind: "collection", name: origin.collection.id }]
            : []
      ),
      ...(excluded ? { excluded } : {}),
    }))
    .filter(({ from }) => from.length > 0);

/** A run's Every stage group -> the run's proposed `spec.skillCards`. */
const toRunSkillCards = (
  skills: readonly StageSkill[]
): WorkflowRunSkillCard[] =>
  skills.map(({ skill, from, excluded }) => ({
    ref: skill.id,
    from: from.filter(
      (origin): origin is WorkflowRunSkillCard["from"][number] =>
        origin.kind !== "agent" && origin.kind !== "collection"
    ),
    ...(excluded ? { excluded } : {}),
  }));

/** The SkillCards the plan excludes from `stage` of `run`, by its skills. */
const planExclusionsOf = (run: PlanRun, stage: StageRun) => {
  const own = (run.excludedSkills ?? []).map(({ id }) => id);
  return (
    run.skills?.stages.find(({ stageId }) => stageId === stage.stageId)
      ?.skills ?? []
  )
    .filter(({ skill, excluded }) => excluded && !own.includes(skill.id))
    .map(({ skill }) => ({ ref: skill.id }));
};

const toStageStatus = (
  run: PlanRun,
  stage: StageRun,
  {
    agentRunName = defaultAgentRunName(run),
    sessionMessages = () => undefined,
  }: PlanRunEncoding
): ProposedWorkflowRunStageStatus => {
  const agentRun = agentRunName(stage);
  const messages = sessionMessages(stage);
  const exclude = planExclusionsOf(run, stage);
  return {
    name: stage.stageId,
    displayName: stage.name,
    agentRef: stage.agent.id,
    ...(stage.instructions ? { instructions: stage.instructions } : {}),
    ...(stage.requiresApproval || stage.asksQuestions
      ? {
          execution: {
            ...(stage.requiresApproval ? { mode: "approve" as const } : {}),
            ...(stage.asksQuestions ? { askUser: true } : {}),
          },
        }
      : {}),
    ...(exclude.length > 0 ? { skills: { exclude } } : {}),
    phase: toPhase(stage.status),
    ...(agentRun != null ? { agentRunName: agentRun } : {}),
    ...(stage.startedAt != null ? { startTime: stage.startedAt } : {}),
    ...(stage.completedAt != null ? { completionTime: stage.completedAt } : {}),
    ...(stage.status === "AwaitingApproval" || stage.awaitingSince != null
      ? {
          awaitingDecision: {
            since:
              stage.awaitingSince ?? stage.startedAt ?? run.startedAt ?? "",
          },
        }
      : {}),
    ...(stage.approvedAt != null ? { approvedAt: stage.approvedAt } : {}),
    ...(stage.commits != null
      ? {
          commits: stage.commits.map(({ hash, message, url }) => ({
            hash,
            message,
            ...(url ? { url } : {}),
          })),
        }
      : {}),
    ...(messages != null ? { sessionMessages: messages } : {}),
  };
};

/**
 * Plan run -> its AgentWorkflowRun, as the controller would hold it: named
 * `run.name`, created at `run.createdAt`, labelled with its start
 * (`START_LABEL`) and its application, env `APP_ID` and `TARGET_BRANCH`,
 * the plan as `workflowRef`, the proposed target profile and archetype the
 * run was started with, the run's own exclusions, the skill cards every
 * stage gets (its Every stage group) and, once canceled, `cancel` (the
 * Hub's cancel route sets it, `runCancel`). Its status: its phase (waiting
 * for a decision is Running with the stage's
 * `awaitingDecision`), times, the Ready condition its reasons come from
 * (`reasonConditions`) and its stages, each with the plan's exclusions.
 */
export const fromPlanRun = (
  run: PlanRun,
  encoding: PlanRunEncoding = {}
): ProposedWorkflowRun => {
  const exclude = (run.excludedSkills ?? []).map(({ id }) => ({ ref: id }));
  const { application, skills, targetProfile, archetype } = run;
  const conditions = reasonConditions(run);
  return {
    metadata: {
      name: run.name,
      labels: {
        ...(run.startLabel != null ? { [START_LABEL]: run.startLabel } : {}),
        ...(application != null
          ? { [APPLICATION_LABEL]: String(application.id) }
          : {}),
      },
      creationTimestamp: run.createdAt,
    },
    spec: {
      workflowRef: run.plan.id,
      ...(run.modelId != null ? { gateway: run.modelId } : {}),
      ...(application != null
        ? { env: appEnv(application.id, run.targetBranch) }
        : run.targetBranch
          ? {
              env: [{ name: RUN_ENV.TARGET_BRANCH, value: run.targetBranch }],
            }
          : {}),
      ...(targetProfile !== undefined
        ? {
            targetProfile: targetProfile !== null ? { ...targetProfile } : null,
            ...(targetProfile !== null && archetype != null
              ? { archetype: { ...archetype } }
              : {}),
          }
        : {}),
      ...(exclude.length > 0 ? { skills: { exclude } } : {}),
      ...(skills != null
        ? {
            skillCards: toRunSkillCards(
              skills.everyStage.flatMap((group) => group.skills)
            ),
          }
        : {}),
      ...(run.status === "Canceled" ? { cancel: true } : {}),
    },
    status: {
      phase: toPhase(run.status),
      ...(run.startedAt != null ? { startTime: run.startedAt } : {}),
      ...(run.completedAt != null ? { completionTime: run.completedAt } : {}),
      ...(conditions != null ? { conditions } : {}),
      stages: run.stageRuns.map((stage) => toStageStatus(run, stage, encoding)),
    },
  };
};

/** A workflow run the UI created -> what it was started with. */
export const toWorkflowRunStartOf = (
  run: ProposedWorkflowRun
): WorkflowRunStart => {
  const { appId, targetBranch } = runHubCoordinates(run.spec.env);
  const params = Object.fromEntries(
    (run.spec.params ?? []).map(({ name, value }) => [name, String(value)])
  );
  const startLabel = run.metadata.labels?.[START_LABEL];
  return {
    workflowRef: run.spec.workflowRef,
    applicationId: Number(
      run.metadata.labels?.[APPLICATION_LABEL] ?? appId ?? NaN
    ),
    targetBranch: targetBranch ?? "",
    ...(startLabel != null && startLabel !== "" ? { startLabel } : {}),
    ...(run.spec.gateway ? { gateway: run.spec.gateway } : {}),
    ...(Object.keys(params).length > 0 ? { params } : {}),
    ...(run.spec.skills?.exclude?.length
      ? { excludedSkills: run.spec.skills.exclude.map(({ ref }) => ref) }
      : {}),
    ...(run.spec.targetProfile !== undefined
      ? {
          targetProfile:
            run.spec.targetProfile !== null
              ? { id: run.spec.targetProfile.id }
              : null,
        }
      : {}),
    ...(run.spec.archetype != null
      ? { archetype: { id: run.spec.archetype.id } }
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
 * The harness's termination record of a run: its stop reason, unless it
 * reported none its verification, and its push record (with a status the
 * controller does not know for `unknown`).
 */
const toTerminationData = ({
  failureReason: stopReason,
  verification,
  push,
}: Pick<StageAgentRun, "failureReason" | "verification" | "push">):
  Crd.HarnessTerminationData | undefined => {
  const { result, reason, commit } = verification ?? {};
  const record =
    result != null && result !== "notReported"
      ? {
          status: result === "unknown" ? "notKnown" : result,
          ...(reason != null ? { reason } : {}),
          ...(commit != null ? { commit } : {}),
        }
      : undefined;
  if (stopReason == null && record == null && push == null) return undefined;
  return {
    ...(stopReason != null ? { stopReason } : {}),
    ...(record != null ? { verification: record } : {}),
    ...(push != null
      ? {
          push: {
            ...push,
            status: push.status === "unknown" ? "notKnown" : push.status,
          },
        }
      : {}),
  };
};

/**
 * Stage agent run -> its AgentRun, labelled with its workflow run
 * (`workflowRunName`) and stage, as the controller labels it. `acpReady`
 * is the `ACPReady` condition, with the controller's reasons; the failure
 * reason the harness's stop reason; the waiting reason the Succeeded
 * condition of a sandbox pod that does not run yet; the verification the
 * `Verified` condition and the harness's record, and the push its record.
 */
export const fromStageAgentRun = (
  run: StageAgentRun,
  {
    workflowRunName,
    agentRef = "",
  }: { workflowRunName: string; agentRef?: string }
): ProposedAgentRun => {
  const usage = toRunUsage(run.usage);
  const terminationData = toTerminationData(run);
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
      ...(run.skills != null ? { skills: run.skills } : {}),
      ...(terminationData != null ? { terminationData } : {}),
      ...(conditions.length > 0 ? { conditions } : {}),
    },
  };
};

/**
 * Agent test run -> its AgentRun: the added skills as the
 * proposed `spec.skillCards`, the target branch as env `TARGET_BRANCH`,
 * the failure reason as the harness's `stopReason`, or as the Succeeded
 * condition of a run that failed before it had a pod, the waiting reason
 * as that of a Pending run with no start time,
 * `acpReady` as the `ACPReady` condition, and the verification as the
 * `Verified` condition and the harness's record, and the push its record.
 */
export const fromAgentTestRun = (run: AgentTestRun): ProposedAgentRun => {
  // No start time: the controller found no Agent to run.
  const hasNoAgent = run.phase === "Failed" && run.startedAt == null;
  // A run that waits on its Agent is Pending, with no start time yet.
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
            reason: "AgentNotReady",
            message: run.waitingReason,
          },
        ]
      : []),
    ...(hasNoAgent
      ? [
          {
            type: SUCCEEDED_CONDITION,
            status: "False" as const,
            reason: "AgentNotFound",
            message: run.failureReason,
          },
        ]
      : []),
    ...(run.verification != null
      ? [toVerifiedCondition(run.verification)]
      : []),
  ];
  const terminationData = hasNoAgent ? undefined : toTerminationData(run);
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
      ...(run.modelId != null ? { gateway: run.modelId } : {}),
    },
    status: {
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

/**
 * Application migration views -> the answer of the proposed
 * `applicationmigrations` route, in id order.
 */
export const fromApplicationMigrations = (
  views: ApplicationMigrationMap,
  applicationNames?: ApplicationNameIndex
): ApplicationMigrationResource[] =>
  Object.entries(views)
    .map(([key, { runPhase, stages, ...view }]) => {
      const id = Number(key);
      return {
        application: { id, name: applicationNames?.get(id) ?? `#${id}` },
        ...view,
        ...(runPhase != null ? { runPhase: toSpelledPhase(runPhase) } : {}),
        stages: stages.map((stage) => ({
          ...stage,
          phase: toSpelledPhase(stage.phase),
        })),
      };
    })
    .sort((a, b) => a.application.id - b.application.id);
