import type { Archetype } from "@app/api/models";

import {
  Agent,
  ApplicationMigrationCommit,
  ApplicationMigrationDisplayStatus,
  ApplicationMigrationView,
  ApplicationPreflightStatus,
  ConfigurationCheck,
  EntityId,
  EntityRef,
  MigrationPlan,
  ModelProjection,
  PlanRun,
  PlanStage,
  RunStatus,
  StageRun,
  VerificationStatus,
} from "./types";

/**
 * The migration of an application the aggregate does not list: no Plan
 * resolves for it. A backend may omit unconfigured applications.
 */
export const UNCONFIGURED_MIGRATION: ApplicationMigrationView = {
  configured: false,
  intervention: "none",
  stages: [],
};

const TERMINAL_RUN_PHASES: readonly RunStatus[] = ["Succeeded", "Failed"];

/** True for a run phase that will not change any more. */
export const isTerminalRunPhase = (phase: RunStatus | undefined) =>
  phase != null && TERMINAL_RUN_PHASES.includes(phase);

/**
 * The i18n key shown in place of a duration that cannot be read: not started
 * yet, not finished yet, or (a finished run without its times) unavailable.
 */
export const durationFallbackKey = (phase: RunStatus) =>
  phase === "Pending"
    ? "terms.notStarted"
    : isTerminalRunPhase(phase)
      ? "agentic.common.unavailable"
      : "agentic.stageRunsTable.notFinished";

/**
 * A run's Started sort value: its start time, with a pending run (not
 * started yet) as the newest and a run without a start time as the oldest.
 */
export const startedSortValue = (status: string, startedAt?: string): number =>
  status === "Pending"
    ? Number.MAX_SAFE_INTEGER
    : startedAt
      ? Date.parse(startedAt)
      : 0;

/**
 * True while a run, stage or agent run waits for a human decision: nothing
 * changes on its own until somebody approves or rejects.
 */
export const isAwaitingDecision = (status: RunStatus | undefined) =>
  status === "AwaitingApproval";

/** True while a run can still change (used to decide whether to poll). */
export const isActivePlanRun = (run: PlanRun | undefined) =>
  run != null && !isTerminalRunPhase(run.status);

/** The stage definition a stage run was started with (the run's snapshot). */
export const getStageDefinition = (stageRun: StageRun): PlanStage => ({
  id: stageRun.stageId,
  name: stageRun.name,
  agent: stageRun.agent,
  instructions: stageRun.instructions,
  requiresApproval: stageRun.requiresApproval,
  order: stageRun.order,
});

/**
 * Stages in execution order: plan stages, stage runs or resolved skill
 * stages, as a sorted copy.
 */
export const inStageOrder = <T extends { order: number }>(
  stages: readonly T[]
): T[] => [...stages].sort((a, b) => a.order - b.order);

/** A plan's stages in execution order. */
export const planStagesInOrder = (plan: Pick<MigrationPlan, "stages">) =>
  inStageOrder(plan.stages);

/** Stage runs in execution order. */
export const getOrderedStageRuns = (run: PlanRun): StageRun[] =>
  inStageOrder(run.stageRuns);

/**
 * An application's preflight outcome. An absent one counts as blocked:
 * nothing offers to start an application whose readiness is not known.
 */
export const preflightStatus = (migration: {
  preflight?: ApplicationPreflightStatus;
}): ApplicationPreflightStatus => migration.preflight ?? "blocked";

/** True when the preflight lets the application start a migration. */
export const isPreflightReady = (migration: {
  preflight?: ApplicationPreflightStatus;
}) => preflightStatus(migration) === "ready";

/**
 * Display status of an application's migration. Precedence is a product rule:
 * configuration first, then a pending human decision, then the run phase, then
 * the preflight outcome.
 */
export const getMigrationDisplayStatus = (
  migration: ApplicationMigrationView
): ApplicationMigrationDisplayStatus => {
  if (!migration.configured) return "notConfigured";
  if (migration.intervention === "actionRequired") return "actionRequired";
  if (migration.runPhase === "Pending") return "pending";
  if (migration.runPhase === "Running") return "running";
  if (migration.runPhase === "Failed") return "failed";
  if (migration.runPhase === "Succeeded") return "succeeded";
  const preflight = preflightStatus(migration);
  if (preflight === "blocked") return "preflightBlocked";
  if (preflight === "reviewRequired") return "reviewRequired";
  return "preflightReady";
};

/**
 * True for an Agent with no model (an Agent CRD with no gateway, as the
 * controller ships its own): its model reference has an empty id. It reads
 * "None" and "has no model", never as a model that is not verified.
 */
export const agentHasNoModel = (agent: Pick<Agent, "model">) =>
  agent.model.id === "";

/**
 * True for a Model agents can use: Ready on the Hub, whether its connection
 * was verified or its provider has nothing to verify. Pending, unreachable
 * and a Model the models list does not have (`undefined`) are not.
 */
export const isUsableModel = (
  model: { verificationStatus: VerificationStatus } | undefined
) =>
  model?.verificationStatus === "verified" ||
  model?.verificationStatus === "notVerified";

/** A stage whose agent's model cannot be used yet, with what it resolved to. */
interface StageWithUnverifiedModel {
  stage: PlanStage;
  /** Undefined when the stage's agent no longer exists. */
  agent?: Agent;
  /** Undefined when the agent's model no longer exists. */
  model?: ModelProjection;
}

/**
 * Stages of `plan`, in order, whose agent's model agents cannot use
 * (`isUsableModel`), or whose agent or model is missing. An agent with no
 * model at all is not here: it is in
 * `getStagesWithoutModel`. The Models check and the plan's configuration
 * alert both read it.
 */
export const getStagesWithUnverifiedModel = (
  plan: MigrationPlan,
  agents: Agent[],
  models: ModelProjection[]
): StageWithUnverifiedModel[] =>
  planStagesInOrder(plan)
    .map((stage) => {
      const agent = agents.find((candidate) => candidate.id === stage.agent.id);
      const model = models.find(
        (candidate) => candidate.id === agent?.model.id
      );
      return { stage, agent, model };
    })
    .filter(
      ({ agent, model }) =>
        !(agent != null && agentHasNoModel(agent)) && !isUsableModel(model)
    );

/**
 * Stages of `plan`, in order, whose agent has no model: a plan run cannot
 * start them (the run refuses with `noModel`). The agent model check and the
 * plan's configuration alert both read it.
 */
export const getStagesWithoutModel = (
  plan: MigrationPlan,
  agents: Agent[]
): { stage: PlanStage; agent: Agent }[] =>
  planStagesInOrder(plan).flatMap((stage) => {
    const agent = agents.find((candidate) => candidate.id === stage.agent.id);
    return agent != null && agentHasNoModel(agent) ? [{ stage, agent }] : [];
  });

/**
 * A stage Agent that fails every run the dialog starts although it has a
 * Model: several Models and the run picks none, or a required parameter
 * without a default (`MigrationPlan.runBlocker`). Only when there is one:
 * the Agents check above covers an Agent with no Model.
 */
const stageAgentRunChecks = (plan: MigrationPlan): ConfigurationCheck[] => {
  const blocker = plan.runBlocker;
  if (blocker?.kind === "severalModels") {
    return [
      {
        id: "stageAgentRuns",
        labelKey: "agentic.plan.configurationCheck.stageAgentRuns.label",
        status: "issue",
        detailKey:
          "agentic.plan.configurationCheck.stageAgentRuns.severalModels",
        detailValues: {
          agent: blocker.agent.name,
          models: blocker.models.join(", "),
        },
      },
    ];
  }
  if (blocker?.kind === "missingParameter") {
    return [
      {
        id: "stageAgentRuns",
        labelKey: "agentic.plan.configurationCheck.stageAgentRuns.label",
        status: "issue",
        detailKey:
          "agentic.plan.configurationCheck.stageAgentRuns.missingParameter",
        detailValues: {
          agent: blocker.agent.name,
          parameter: blocker.parameter,
        },
      },
    ];
  }
  return [];
};

/**
 * Configuration checks of a Plan: its stages have agents, those agents have
 * a model (one, with every required parameter defaulted, when that fails a
 * run), and their models are verified; then, once the Hub reports it, the
 * plan is Ready (every stage Agent exists and is Ready: a run of a plan
 * that is not waits without starting). A plan no target profile uses is not a configuration
 * problem (it runs when someone picks it), so there is no target profile
 * check.
 * Pass `undefined` for `agents` or `models`
 * while they are loading or failed to load: the checks that read them are
 * then not evaluated rather than reported as an issue.
 */
export const getPlanConfigurationChecks = (
  plan: MigrationPlan,
  agents: Agent[] | undefined,
  models: ModelProjection[] | undefined
): ConfigurationCheck[] => {
  const unavailableStages =
    agents != null && models != null
      ? getStagesWithUnverifiedModel(plan, agents, models)
      : undefined;
  const modellessStages =
    agents != null ? getStagesWithoutModel(plan, agents) : undefined;
  return [
    {
      id: "stages",
      labelKey: "agentic.plan.configurationCheck.stages.label",
      status: plan.stages.length > 0 ? "passed" : "issue",
      detailKey:
        plan.stages.length > 0
          ? "agentic.plan.configurationCheck.stages.assigned"
          : "agentic.plan.configurationCheck.stages.empty",
      detailValues:
        plan.stages.length > 0 ? { count: plan.stages.length } : undefined,
    },
    modellessStages == null
      ? {
          id: "agentModels",
          labelKey: "agentic.plan.configurationCheck.agentModels.label",
          status: "notEvaluated",
          detailKey: "agentic.plan.configurationCheck.agentModels.notEvaluated",
        }
      : {
          id: "agentModels",
          labelKey: "agentic.plan.configurationCheck.agentModels.label",
          status: modellessStages.length === 0 ? "passed" : "issue",
          detailKey:
            modellessStages.length === 0
              ? "agentic.plan.configurationCheck.agentModels.passed"
              : "agentic.plan.configurationCheck.agentModels.missing",
          detailValues:
            modellessStages.length > 0
              ? { count: modellessStages.length }
              : undefined,
        },
    ...stageAgentRunChecks(plan),
    unavailableStages == null
      ? {
          id: "models",
          labelKey: "agentic.plan.configurationCheck.models.label",
          status: "notEvaluated",
          detailKey: "agentic.plan.configurationCheck.models.notEvaluated",
        }
      : {
          id: "models",
          labelKey: "agentic.plan.configurationCheck.models.label",
          status: unavailableStages.length === 0 ? "passed" : "issue",
          detailKey:
            unavailableStages.length === 0
              ? "agentic.plan.configurationCheck.models.available"
              : "agentic.plan.configurationCheck.models.unavailable",
          detailValues:
            unavailableStages.length > 0
              ? { count: unavailableStages.length }
              : undefined,
        },
    ...(plan.readiness != null
      ? [
          {
            id: "ready",
            labelKey: "agentic.plan.configurationCheck.ready.label",
            status: plan.readiness.ready ? "passed" : "issue",
            detailKey: plan.readiness.ready
              ? "agentic.plan.configurationCheck.ready.passed"
              : "agentic.plan.configurationCheck.ready.notReady",
          } satisfies ConfigurationCheck,
        ]
      : []),
  ];
};

/**
 * Every migration plan an application can run: the plan of each of its
 * migration paths, once each, in path order. Without the paths (a server
 * that does not report them), its default plan. An application counts for
 * each of these plans, like a plan's `applicationImpact`.
 */
export const getApplicationPlans = (
  migration: ApplicationMigrationView
): EntityRef[] => {
  if (migration.migrationPaths == null) {
    return migration.plan != null ? [migration.plan] : [];
  }
  const byId = new Map<EntityId, EntityRef>();
  for (const { plan } of migration.migrationPaths) {
    if (plan != null && !byId.has(plan.id)) byId.set(plan.id, plan);
  }
  return [...byId.values()];
};

/** A commit belongs to an application when it names it or names none. */
export const isCommitOf = (
  commit: ApplicationMigrationCommit,
  applicationId: number | undefined
) =>
  commit.application == null ||
  applicationId == null ||
  commit.application.id === applicationId;

/**
 * When a stage awaiting approval stopped (`awaitingSince`). A `StageRun`
 * has no completion time until it is approved, but the waiting is not the
 * agent's work, so its clock stops there.
 */
const awaitingSince = (stageRun?: Pick<StageRun, "awaitingSince">) =>
  stageRun?.awaitingSince != null
    ? Date.parse(stageRun.awaitingSince)
    : Number.NaN;

/** Seconds from `startedAt` to `end`, or undefined when either is unknown. */
const secondsBetween = (startedAt: string | undefined, end: number) => {
  if (!startedAt) return undefined;
  const seconds = Math.round((end - Date.parse(startedAt)) / 1000);
  return seconds >= 0 ? seconds : undefined;
};

/**
 * The end of a run's or stage's clock: its completion, now while it is
 * running, or `awaiting()` while it waits for approval. NaN for a finished
 * one without a completion time.
 */
const clockEnd = (
  { status, completedAt }: { status: RunStatus; completedAt?: string },
  awaiting: () => number,
  now: number
) =>
  completedAt
    ? Date.parse(completedAt)
    : status === "AwaitingApproval"
      ? awaiting()
      : TERMINAL_RUN_PHASES.includes(status)
        ? Number.NaN
        : now;

/**
 * Seconds a stage has taken: from start to completion, or to
 * now while it is running. A stage awaiting approval stops when it began
 * to wait. Undefined while Pending, for a finished stage without a
 * completion time and for an awaiting stage that does not say since when. `StageRun`
 * carries no duration field; this is the one place it is derived.
 */
export function stageRunDurationSeconds(
  stageRun: Pick<
    StageRun,
    "status" | "startedAt" | "completedAt" | "awaitingSince"
  >,
  now: number = Date.now()
): number | undefined {
  if (stageRun.status === "Pending") return undefined;
  return secondsBetween(
    stageRun.startedAt,
    clockEnd(stageRun, () => awaitingSince(stageRun), now)
  );
}

/**
 * Seconds a plan run has taken: from start to completion, or to
 * now while it is running. A run awaiting approval stops where its awaiting
 * stage stopped, so the wait for a decision does not count. Undefined while
 * Pending (a pending run's `startedAt` is not a start; see
 * `docs/agentic-handoff.md` section 8), for a finished run without a completion time and
 * for an awaiting run whose stage does not say since when it waits. `PlanRun` carries no
 * duration field; this is the one place it is derived.
 */
export function planRunDurationSeconds(
  planRun: Pick<PlanRun, "status" | "startedAt" | "completedAt"> & {
    stageRuns: Pick<StageRun, "status" | "awaitingSince">[];
  },
  now: number = Date.now()
): number | undefined {
  if (planRun.status === "Pending") return undefined;
  return secondsBetween(
    planRun.startedAt,
    clockEnd(
      planRun,
      () =>
        awaitingSince(
          planRun.stageRuns.find((s) => s.status === "AwaitingApproval")
        ),
      now
    )
  );
}

/** Where a plan run is: one of its stages and that stage's place in the run. */
interface CurrentStage {
  stageRun: StageRun;
  /** 1-based position in stage order. */
  position: number;
  total: number;
}

/**
 * The stage a plan run is at, for the run status line ("Stage n of m:
 * {stage}") and the runs table: the stage awaiting
 * approval, else the running one, else the failed one, else the one
 * starting (Pending, its agent run created). Undefined while no stage is in
 * one of these states (a pending or succeeded run).
 */
export function getCurrentStage(planRun: PlanRun): CurrentStage | undefined {
  const stageRuns = getOrderedStageRuns(planRun);
  const matches = [
    (stageRun: StageRun) => stageRun.status === "AwaitingApproval",
    (stageRun: StageRun) => stageRun.status === "Running",
    (stageRun: StageRun) => stageRun.status === "Failed",
    (stageRun: StageRun) =>
      stageRun.status === "Pending" && stageRun.starting === true,
  ];
  for (const match of matches) {
    const index = stageRuns.findIndex(match);
    if (index >= 0) {
      return {
        stageRun: stageRuns[index],
        position: index + 1,
        total: stageRuns.length,
      };
    }
  }
  return undefined;
}

/**
 * True when the run includes an application that is a member of the
 * archetype. Membership is the Hub's current `archetype.applications`, not
 * the migration path of the run's plan: a plan without a path, or one plan
 * run on applications of several archetypes, still counts for each of them.
 */
export const runTouchesArchetype = (
  run: Pick<PlanRun, "applications">,
  archetype: Pick<Archetype, "applications">
): boolean => {
  const members = new Set(
    (archetype.applications ?? []).map((application) => application.id)
  );
  return run.applications.some((application) => members.has(application.id));
};

/** The archetypes the run touches (see `runTouchesArchetype`), by name. */
export const runArchetypes = <
  T extends Pick<Archetype, "name" | "applications">,
>(
  run: Pick<PlanRun, "applications">,
  archetypes: T[]
): T[] =>
  archetypes
    .filter((archetype) => runTouchesArchetype(run, archetype))
    .sort((a, b) => a.name.localeCompare(b.name));
