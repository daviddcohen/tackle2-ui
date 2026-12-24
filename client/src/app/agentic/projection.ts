import { capabilities } from "./capabilities";
import {
  Agent,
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
 * The migration of an application the server does not list: it has not run. A
 * server that reports the configuration may leave out applications without one.
 */
export const unlistedMigration = (): ApplicationMigrationView => ({
  configured: !(
    capabilities.applicationMigrations || capabilities.targetProfilePlans
  ),
  intervention: "none",
  stages: [],
});

/**
 * Archetype, then target profile, with numbers by value ("Java 8" before "Java
 * 11").
 */
export const compareMigrationPaths = (
  a: { archetype: { name: string }; targetProfile: { name: string } },
  b: { archetype: { name: string }; targetProfile: { name: string } }
) =>
  a.archetype.name.localeCompare(b.archetype.name, undefined, {
    numeric: true,
  }) ||
  a.targetProfile.name.localeCompare(b.targetProfile.name, undefined, {
    numeric: true,
  });

const IS_TERMINAL: Record<RunStatus, boolean> = {
  Pending: false,
  Running: false,
  AwaitingApproval: false,
  Succeeded: true,
  Failed: true,
  Canceled: true,
};

/** A status this UI does not know (a newer Hub) counts as active. */
export const isTerminalRunPhase = (phase: RunStatus | undefined) =>
  phase != null && IS_TERMINAL[phase] === true;

/** The i18n key shown in place of a duration that is not known. */
export const durationFallbackKey = (phase: RunStatus) =>
  phase === "Pending"
    ? "terms.notStarted"
    : isTerminalRunPhase(phase)
      ? "agentic.common.unavailable"
      : "agentic.stageRunsTable.notFinished";

/**
 * A pending run sorts as the newest, and a run without a start time as the
 * oldest.
 */
export const startedSortValue = (status: string, startedAt?: string): number =>
  status === "Pending"
    ? Number.MAX_SAFE_INTEGER
    : startedAt
      ? Date.parse(startedAt)
      : 0;

export const isAwaitingDecision = (status: RunStatus | undefined) =>
  status === "AwaitingApproval";

export const isActivePlanRun = (run: PlanRun | undefined) =>
  run != null && !isTerminalRunPhase(run.status);

export const getStageDefinition = (stageRun: StageRun): PlanStage => ({
  id: stageRun.stageId,
  name: stageRun.name,
  agent: stageRun.agent,
  instructions: stageRun.instructions,
  requiresApproval: stageRun.requiresApproval,
  order: stageRun.order,
});

export const inStageOrder = <T extends { order: number }>(
  stages: readonly T[]
): T[] => [...stages].sort((a, b) => a.order - b.order);

export const planStagesInOrder = (plan: Pick<MigrationPlan, "stages">) =>
  inStageOrder(plan.stages);

export const getOrderedStageRuns = (
  run: Pick<PlanRun, "stageRuns">
): StageRun[] => inStageOrder(run.stageRuns);

/**
 * An absent preflight counts as blocked: nothing offers to start an application
 * whose readiness is not known.
 */
export const preflightStatus = (migration: {
  preflight?: ApplicationPreflightStatus;
}): ApplicationPreflightStatus => migration.preflight ?? "blocked";

/**
 * A pending decision comes first, then the status of the run. Only an
 * application that has not run shows its configuration and its preflight.
 */
export const getMigrationDisplayStatus = (
  migration: ApplicationMigrationView
): ApplicationMigrationDisplayStatus => {
  if (migration.intervention === "actionRequired") return "actionRequired";
  switch (migration.runPhase) {
    case "Pending":
      return "pending";
    case "Running":
      return "running";
    case "Failed":
      return "failed";
    case "Succeeded":
      return "succeeded";
    case "Canceled":
      return "canceled";
    // `intervention` says when a decision is pending.
    case "AwaitingApproval":
    case undefined:
      break;
    // A phase this UI does not know (a newer Hub) shows as itself.
    default:
      return migration.runPhase satisfies never;
  }
  if (!migration.configured) return "notConfigured";
  const preflight = preflightStatus(migration);
  if (preflight === "blocked") return "preflightBlocked";
  if (preflight === "reviewRequired") return "reviewRequired";
  return "preflightReady";
};

/** The agents that the controller ships have no model: the id is empty. */
export const agentHasNoModel = (agent: Pick<Agent, "model">) =>
  agent.model.id === "";

/** A model is also usable when its provider has nothing to verify. */
export const isUsableModel = (
  model: { verificationStatus: VerificationStatus } | undefined
) =>
  model?.verificationStatus === "verified" ||
  model?.verificationStatus === "notVerified";

type AgentModels = Pick<Agent, "model" | "otherModels">;

/** Every model the agent names. */
export const agentModels = (agent: AgentModels): EntityRef[] =>
  agentHasNoModel(agent) ? [] : [agent.model, ...(agent.otherModels ?? [])];

/**
 * The models a run of these agents can name, as one model serves them all.
 * Undefined when each agent has exactly one: the run then names none.
 */
export const getRunModels = (
  agents: AgentModels[],
  models: ModelProjection[]
): ModelProjection[] | undefined => {
  const allowed = agents.map(agentModels);
  if (allowed.every(({ length }) => length === 1)) return undefined;
  return models
    .filter(
      (model) =>
        isUsableModel(model) &&
        allowed.every(
          (own) => own.length === 0 || own.some(({ id }) => id === model.id)
        )
    )
    .sort((a, b) => a.name.localeCompare(b.name));
};

/**
 * The model in use: the chosen one, else the only one or the default. Null
 * asks for one, and so does a chosen one that is no longer an option.
 */
export const toRunModel = (
  options: ModelProjection[] = [],
  chosen?: EntityId | null
): ModelProjection | undefined =>
  chosen !== undefined
    ? options.find(({ id }) => id === chosen)
    : options.length === 1
      ? options[0]
      : options.find(({ isOrganizationDefault }) => isOrganizationDefault);

/** `getRunModels` of the plan's agents as they are now. */
const planRunModels = (
  { stages }: MigrationPlan,
  agents: Agent[],
  models: ModelProjection[]
) =>
  getRunModels(
    stages.flatMap(
      ({ agent }) => agents.find(({ id }) => id === agent.id) ?? []
    ),
    models
  );

interface StageWithUnverifiedModel {
  stage: PlanStage;
  agent: Agent;
  /** Undefined when the model no longer exists. */
  model?: ModelProjection;
}

/**
 * None when a run has to name a model. Leaves out a stage whose agent is not in
 * `agents`, as its model is not known.
 */
export const getStagesWithUnverifiedModel = (
  plan: MigrationPlan,
  agents: Agent[],
  models: ModelProjection[]
): StageWithUnverifiedModel[] => {
  if (planRunModels(plan, agents, models) != null) return [];
  return planStagesInOrder(plan).flatMap((stage) => {
    const agent = agents.find((candidate) => candidate.id === stage.agent.id);
    if (agent == null) return [];
    const model = models.find((candidate) => candidate.id === agent.model.id);
    return isUsableModel(model) ? [] : [{ stage, agent, model }];
  });
};

/** The label and the detail of a check are texts under its `id`. */
const check = (
  id: string,
  status: ConfigurationCheck["status"],
  detail: string,
  detailValues?: ConfigurationCheck["detailValues"]
): ConfigurationCheck => ({
  id,
  labelKey: `agentic.plan.configurationCheck.${id}.label`,
  status,
  detailKey: `agentic.plan.configurationCheck.${id}.${detail}`,
  detailValues,
});

/** A check that needs a list that is loading or could not be read. */
const notEvaluated = (id: string): ConfigurationCheck => ({
  id,
  labelKey: `agentic.plan.configurationCheck.${id}.label`,
  status: "notEvaluated",
  detailKey: "agentic.plan.configurationCheck.notEvaluated",
});

/**
 * Pass `undefined` for `agents` or `models` while they are not read: their
 * checks then say so instead of reporting an issue. That no target profile uses
 * the plan is not an issue, since a user can still pick the plan for a run.
 */
export const getPlanConfigurationChecks = (
  plan: MigrationPlan,
  agents: Agent[] | undefined,
  models: ModelProjection[] | undefined
): ConfigurationCheck[] => {
  const stageCount = plan.stages.length;
  const { runBlocker } = plan;
  // Not `plan.runModels`: the plan is read less often than the models.
  const runModels = agents && models && planRunModels(plan, agents, models);
  const unverified =
    agents &&
    models &&
    getStagesWithUnverifiedModel(plan, agents, models).length;
  return [
    stageCount > 0
      ? check("stages", "passed", "assigned", { count: stageCount })
      : check("stages", "issue", "empty"),
    ...(runModels?.length === 0
      ? [check("agentModels", "issue", "noUsable")]
      : []),
    ...(runBlocker?.kind === "missingParameter"
      ? [
          check("stageAgentRuns", "issue", "missingParameter", {
            agent: runBlocker.agent.name,
            parameter: runBlocker.parameter,
          }),
        ]
      : []),
    unverified == null
      ? notEvaluated("models")
      : unverified > 0
        ? check("models", "issue", "unavailable", { count: unverified })
        : check("models", "passed", "available"),
    ...(plan.readiness == null
      ? []
      : [
          plan.readiness.ready
            ? check("ready", "passed", "passed")
            : check("ready", "issue", "notReady"),
        ]),
  ];
};

/** Seconds from `startedAt` to `end` (ms); undefined when either is unknown. */
const secondsUntil = (startedAt?: string, end?: number) => {
  if (!startedAt || end == null) return undefined;
  const seconds = Math.round((end - Date.parse(startedAt)) / 1000);
  return seconds >= 0 ? seconds : undefined;
};

/** When a run or stage ended (ms): `now` while it goes on. */
const endOf = (
  { status, completedAt }: { status: RunStatus; completedAt?: string },
  now: number
) => {
  if (completedAt) return Date.parse(completedAt);
  return isTerminalRunPhase(status) ? undefined : now;
};

/**
 * Seconds a stage has worked. The clock stops when the stage begins to wait for
 * a decision, and stays there once it is decided.
 */
export function stageRunDurationSeconds(
  stageRun: Pick<
    StageRun,
    "status" | "startedAt" | "completedAt" | "awaitingSince"
  >,
  now: number = Date.now()
): number | undefined {
  const { status, startedAt, awaitingSince } = stageRun;
  if (status === "Pending") return undefined;
  if (awaitingSince) return secondsUntil(startedAt, Date.parse(awaitingSince));
  if (status === "AwaitingApproval") return undefined;
  return secondsUntil(startedAt, endOf(stageRun, now));
}

/**
 * Seconds a plan run has worked, without the time its stages waited for a
 * decision. A wait lasts until the stage is approved, or else until the run
 * ends.
 */
export function planRunDurationSeconds(
  run: Pick<PlanRun, "status" | "startedAt" | "completedAt"> & {
    stageRuns: Pick<StageRun, "status" | "awaitingSince" | "approvedAt">[];
  },
  now: number = Date.now()
): number | undefined {
  const end = endOf(run, now);
  if (run.status === "Pending" || end == null) return undefined;
  const waited = run.stageRuns.reduce(
    (total, { awaitingSince, approvedAt }) =>
      awaitingSince
        ? total +
          (approvedAt ? Date.parse(approvedAt) : end) -
          Date.parse(awaitingSince)
        : total,
    0
  );
  return secondsUntil(run.startedAt, end - waited);
}

export interface CurrentStage {
  stageRun: StageRun;
  /** 1-based position in stage order. */
  position: number;
  total: number;
}

const stagePlaces = (run: Pick<PlanRun, "stageRuns">): CurrentStage[] =>
  getOrderedStageRuns(run).map((stageRun, index, { length }) => ({
    stageRun,
    position: index + 1,
    total: length,
  }));

/**
 * The stage that a run's status line names ("Stage n of m"). A Pending stage
 * counts only once its agent run exists.
 */
export function getCurrentStage(
  run: Pick<PlanRun, "stageRuns">
): CurrentStage | undefined {
  const places = stagePlaces(run);
  const first = (status: RunStatus) =>
    places.find(({ stageRun }) => stageRun.status === status);
  return (
    first("AwaitingApproval") ??
    first("Running") ??
    first("Failed") ??
    first("Canceled") ??
    places.find(({ stageRun }) => stageRun.starting)
  );
}

/** The first stage that has not succeeded, else the last one. */
export function planRunStage(
  run: Pick<PlanRun, "stageRuns">
): CurrentStage | undefined {
  const places = stagePlaces(run);
  return (
    places.find(({ stageRun }) => stageRun.status !== "Succeeded") ??
    places.at(-1)
  );
}

/**
 * Statuses that need a person come first. Canceled is last, as a person ended
 * that run.
 */
export const RUN_STATUS_ATTENTION_ORDER: readonly RunStatus[] = [
  "AwaitingApproval",
  "Failed",
  "Running",
  "Pending",
  "Succeeded",
  "Canceled",
];

/** A status this UI does not know (a newer Hub) comes last. */
export const runStatusAttentionRank = (status: RunStatus): number => {
  const rank = RUN_STATUS_ATTENTION_ORDER.indexOf(status);
  return rank >= 0 ? rank : RUN_STATUS_ATTENTION_ORDER.length;
};
