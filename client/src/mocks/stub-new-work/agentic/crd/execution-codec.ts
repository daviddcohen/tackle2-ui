/**
 * The mock's plans, plan runs and agent runs as Hub resources, read and written
 * through `execution-inverse.ts`. Fields no Hub serves yet are left out of a
 * read and refused in a write, unless `agentic-proposed` is on.
 *
 * As on the Hub, runs have no PUT, and a plan can be deleted while runs use it.
 * A DELETE of an AgentRun removes only a test run: a stage's AgentRun belongs
 * to its workflow run.
 */
import type { HttpHandler } from "msw/http";

import type {
  ApplicationMigrationMap,
  ApplicationMigrationView,
  EntityId,
} from "@app/agentic";
import { isNoPushRun } from "@app/agentic/adapters/agent-runs";
import { toApplicationMigrations } from "@app/agentic/adapters/application-migrations";
import {
  CANCELLED_STOP_REASON,
  stageFailedMessage,
} from "@app/agentic/run-outcome";
import type * as Crd from "@app/api/agentic/contract";
import {
  READY_CONDITION,
  RUN_ENV,
  WORKFLOW_RUN_REASONS,
} from "@app/api/agentic/contract";
import type {
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
} from "@app/api/agentic/proposed";
import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";

import * as catalog from "../catalog";
import { db } from "../db";
import * as execution from "../execution";
import type { MockAgentTestRun, MockPlanRun } from "../fixtures";
import * as observability from "../observability";

import { catalogStore, found, keptName } from "./config-codec";
import {
  agentRunCauses,
  workflowCauses,
  workflowRunCauses,
} from "./crd-schema";
import {
  fromAgentTestRun,
  fromMigrationPlan,
  fromPlanRun,
  toAgentTestRunRequestOf,
  toMigrationPlanRequestOf,
  toWorkflowRunStartOf,
} from "./execution-inverse";
import { generateResourceName } from "./generated-names";
import {
  type HubResourceKind,
  type HubResourceOptions,
  type HubResourceStore,
  hubResourceHandlers,
} from "./hub-resource";

// ------------------------------------------------------------------ kinds

export const WORKFLOW_KIND: HubResourceKind = {
  kind: "AgentWorkflow",
  plural: "agentworkflows",
  specFields: ["guide", "stages", "params"],
  proposedSpecFields: ["displayName", "description"],
  specItemFields: {
    stages: {
      fields: ["name", "agentRef", "instructions", "execution"],
      proposed: ["displayName", "skills"],
    },
  },
  specCauses: ({ spec }) => workflowCauses({ ...spec }),
  managedFilter: true,
  createLabels: { "konveyor.io/managed": "true" },
  seededKind: "plans",
};

/**
 * A run's spec as the Hub creates it: its own address and the Secret with
 * the run's token, after what the client sent.
 */
const withHubAccess = (
  spec: Pick<Crd.AgentRunSpec, "env" | "envFrom">
): object => ({
  ...spec,
  env: [
    ...(spec.env ?? []),
    { name: RUN_ENV.HUB_BASE_URL, value: observability.HUB_URL },
  ],
  envFrom: [
    ...(spec.envFrom ?? []),
    { secretRef: { name: generateResourceName("agentic-run-", () => false) } },
  ],
});

export const WORKFLOW_RUN_KIND: HubResourceKind = {
  kind: "AgentWorkflowRun",
  plural: "agentworkflowruns",
  specFields: [
    "workflowRef",
    "gateway",
    "params",
    "env",
    "envFrom",
    "fileMounts",
    "ttlSecondsAfterFinished",
  ],
  proposedSpecFields: [
    "targetProfile",
    "archetype",
    "skills",
    "skillCards",
    "cancel",
  ],
  createSpec: withHubAccess,
  // Proposed: with the names the mock resolves.
  filledSpecFields: () => [
    "targetProfile",
    "archetype",
    "skills",
    "skillCards",
    "cancel",
  ],
  specCauses: ({ spec }) => workflowRunCauses({ ...spec }),
};

export const AGENT_RUN_KIND: HubResourceKind = {
  kind: "AgentRun",
  plural: "agentruns",
  specFields: [
    "agentRef",
    "params",
    "instructions",
    "gateway",
    "execution",
    "workflowParams",
    "gitConfig",
    "env",
    "envFrom",
    "fileMounts",
    "ttlSecondsAfterFinished",
    "startupDeadlineSeconds",
  ],
  proposedSpecFields: ["skillCards", "cancel"],
  specItemFields: { skillCards: { fields: ["ref"] } },
  createSpec: withHubAccess,
  // Proposed: each added skill once.
  filledSpecFields: () => ["skillCards", "cancel"],
  specCauses: ({ spec }) => agentRunCauses({ ...spec }),
  seededKind: "agentTestRuns",
};

// ------------------------------------------------------ proposed fields

/** `value` without the `keys` it has. */
const without = <T extends object>(value: T, keys: readonly string[]): T =>
  Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key))
  ) as T;

const PROPOSED_STAGE_STATUS = [
  "displayName",
  "skills",
  "startTime",
  "completionTime",
  "awaitingDecision",
  "approvedAt",
  "commits",
  "sessionMessages",
];

/**
 * A phase as a Hub without the proposed cancel serves it (`runCancel`): it
 * has no `Cancelled` phase, so a run the mock canceled reads Failed, as a run
 * whose turn was cancelled in its live session does.
 */
const servedPhase = <T extends string | undefined>(phase: T) =>
  (phase === "Cancelled" ? "Failed" : phase) as Exclude<T, "Cancelled">;

/**
 * What the harness reports for a turn cancelled in its live session (its
 * termination log), which the controller copies into the AgentRun's
 * Succeeded message and, after the stage's name, the workflow run's
 * StageFailed message: how a canceled run reads without `runCancel`.
 */
const CANCELLED_TURN = JSON.stringify({
  exitCode: 1,
  outcome: "failed",
  stopReason: CANCELLED_STOP_REASON,
});

/** `conditions` with the one of `type` replaced by `condition`. */
const withCondition = (
  conditions: Crd.Condition[] | undefined,
  condition: Crd.Condition
) => [
  ...(conditions ?? []).filter(({ type }) => type !== condition.type),
  condition,
];

/**
 * A canceled workflow run's Ready condition as a Hub without `runCancel`
 * serves it: StageFailed at the stage it was canceled in, its turn
 * cancelled. Undefined for a run canceled before a stage started.
 */
const canceledRunCondition = (
  run: ProposedWorkflowRun
): Crd.Condition | undefined => {
  if (run.status?.phase !== "Cancelled") return undefined;
  const stage = run.status.stages
    ?.filter(({ phase }) => phase === "Cancelled")
    .at(-1);
  return stage != null
    ? {
        type: READY_CONDITION,
        status: "False",
        reason: WORKFLOW_RUN_REASONS.stageFailed,
        message: stageFailedMessage(stage.name, CANCELLED_TURN),
      }
    : undefined;
};

/** The conditions of a canceled run, as `canceledRunCondition` serves them. */
const withCanceledCondition = (run: ProposedWorkflowRun) => {
  const ready = canceledRunCondition(run);
  return ready != null
    ? { conditions: withCondition(run.status?.conditions, ready) }
    : {};
};

/**
 * A workflow run without the proposed status fields; `hubResourceHandlers`
 * leaves out the proposed spec fields.
 */
const servedWorkflowRun = (
  run: ProposedWorkflowRun,
  { proposed }: HubResourceOptions
): ProposedWorkflowRun =>
  proposed
    ? run
    : {
        ...run,
        ...(run.status != null
          ? {
              status: {
                ...run.status,
                phase: servedPhase(run.status.phase),
                ...withCanceledCondition(run),
                ...(run.status.stages != null
                  ? {
                      stages: run.status.stages.map((stage) => ({
                        ...without(stage, PROPOSED_STAGE_STATUS),
                        phase: servedPhase(stage.phase),
                      })),
                    }
                  : {}),
              },
            }
          : {}),
      };

/**
 * An AgentRun without the proposed usage, skills and `Cancelled` phase of
 * its status; `hubResourceHandlers` leaves out the proposed spec fields.
 */
const servedAgentRun = (
  run: ProposedAgentRun,
  { proposed }: HubResourceOptions
): ProposedAgentRun =>
  proposed
    ? run
    : {
        ...run,
        ...(run.status != null
          ? {
              status: {
                ...without(run.status, ["usage", "skills"]),
                phase: servedPhase(run.status.phase),
                // Its stage's turn was cancelled, as the harness reports it.
                ...(run.status.phase === "Cancelled" &&
                run.status.conditions != null
                  ? {
                      conditions: run.status.conditions.map((condition) =>
                        condition.type === "Succeeded"
                          ? {
                              ...condition,
                              reason: "Failed",
                              message: CANCELLED_TURN,
                            }
                          : condition
                      ),
                    }
                  : {}),
              },
            }
          : {}),
      };

// -------------------------------------------------------------- workflows

const nameOf = (resource: { metadata: Crd.ObjectMeta }): EntityId =>
  resource.metadata.name ?? "";

/** Plans as AgentWorkflows (the plan id is the name). */
export const workflowStore = catalogStore<
  ReturnType<typeof catalog.getPlan>,
  ProposedWorkflow
>({
  list: catalog.listPlans,
  get: catalog.getPlan,
  encode: fromMigrationPlan,
  annotatedKind: "agentworkflows",
  create: (workflow) =>
    catalog.createPlan(toMigrationPlanRequestOf(workflow), nameOf(workflow)),
  update: (id, workflow, _current, createName) =>
    catalog.updatePlan(id, {
      ...toMigrationPlanRequestOf(workflow),
      name: keptName(workflow.spec, createName),
    }),
  remove: catalog.deletePlan,
});

// ----------------------------------------------------------- workflow runs

/**
 * A plan run as its AgentWorkflowRun (`fromPlanRun`), with what it was
 * posted with (its labels, `spec.params`). A stage that waits without saying
 * since when (no agent message) reports `awaitingDecision.since` empty, which
 * reads back as unknown, as the plan run has it.
 */
export const toWorkflowRun = (run: MockPlanRun): ProposedWorkflowRun => {
  const served = execution.servedRun(run);
  const input = execution.workflowRunInputsOf(run.name);
  const agentRuns = observability.stageAgentRunNamesOf(run);
  const workflowRun = fromPlanRun(served, {
    agentRunName: (stage) => agentRuns.get(stage.stageId),
    sessionMessages: (stage) =>
      run.stageRuns.find(({ stageId }) => stageId === stage.stageId)?.messages,
  });
  const params = Object.entries(input.params ?? {}).map(([name, value]) => ({
    name,
    value,
  }));
  return {
    ...workflowRun,
    metadata: {
      ...workflowRun.metadata,
      // Every label it was posted with, as the Hub keeps them.
      labels: { ...input.labels, ...workflowRun.metadata.labels },
    },
    spec: {
      ...workflowRun.spec,
      ...(params.length > 0 ? { params } : {}),
    },
  };
};

/**
 * An application's migration view with what its own workflow run tells
 * (`own`, composed from it): the run's phase, the stage it is at, whether
 * it waits for a decision and each stage's phase and end, as the client
 * composes them from the Hub's. The mock's result stays where the
 * application's own run succeeded, and a stage's failure details where its
 * own stage failed.
 */
const withOwnRun = (
  view: ApplicationMigrationView,
  own: ApplicationMigrationView
): ApplicationMigrationView => {
  const { currentStage: _stage, result, ...rest } = view;
  // A run that waits for a decision reads AwaitingApproval, as the
  // composed view does.
  const { runPhase } = own;
  return {
    ...rest,
    ...(runPhase != null ? { runPhase } : {}),
    ...(own.currentStage != null ? { currentStage: own.currentStage } : {}),
    intervention: own.intervention,
    ...(runPhase === "Succeeded" && result != null ? { result } : {}),
    stages: own.stages.map((stage, index) => {
      const served = view.stages[index];
      return stage.phase === "Failed" && served?.phase === "Failed"
        ? {
            ...stage,
            ...(served.summary != null ? { summary: served.summary } : {}),
            ...(served.evidence != null ? { evidence: served.evidence } : {}),
          }
        : stage;
    }),
  };
};

/**
 * The migration view of applications, as the proposed
 * `applicationMigrations` route serves it: `execution`'s view, with what a
 * run tells composed from the application's latest run.
 */
export const applicationMigrationsOf = (
  applicationIds: number[]
): ApplicationMigrationMap =>
  Object.fromEntries(
    Object.entries(execution.getApplicationMigrations(applicationIds)).map(
      ([key, view]) => {
        const applicationId = Number(key);
        const run = execution.latestRunFor(applicationId);
        if (run == null) return [applicationId, view];
        const own = toApplicationMigrations({
          applicationIds: [applicationId],
          runs: [toWorkflowRun(run)],
          stageApproval: true,
          // Only the run's fields are read.
          reasons: () => "",
        })[applicationId];
        return [applicationId, withOwnRun(view, own)];
      }
    )
  );

/** Plan runs as AgentWorkflowRuns. */
export const workflowRunStore = (
  options: HubResourceOptions
): HubResourceStore<ProposedWorkflowRun> => {
  const list = () =>
    execution
      .listRunsWithMessages()
      .map((run) => servedWorkflowRun(toWorkflowRun(run), options));
  // One run is encoded alone: a world of hundreds of runs is not.
  const get = (name: string) =>
    execution.hasRun(name)
      ? servedWorkflowRun(
          toWorkflowRun(execution.getRunWithMessages(name)),
          options
        )
      : undefined;
  return {
    list,
    get,
    create: (resource) => {
      const name = nameOf(resource);
      const start = toWorkflowRunStartOf(resource);
      execution.startWorkflowRun({
        name,
        planId: start.workflowRef,
        // A run that names no application (label konveyor.io/application
        // or env APP_ID) is taken, as the Hub takes it, and runs with none.
        ...(Number.isInteger(start.applicationId)
          ? { applicationId: start.applicationId }
          : {}),
        targetBranch: start.targetBranch,
        ...(start.startLabel != null ? { startLabel: start.startLabel } : {}),
        ...(resource.metadata.labels != null
          ? { labels: resource.metadata.labels }
          : {}),
        ...(start.gateway != null ? { gateway: start.gateway } : {}),
        ...(start.params != null ? { params: start.params } : {}),
        ...(start.excludedSkills != null
          ? { excludedSkillIds: start.excludedSkills }
          : {}),
        ...(start.targetProfile !== undefined
          ? { targetProfileId: start.targetProfile?.id ?? null }
          : {}),
        ...(start.archetype != null ? { archetypeId: start.archetype.id } : {}),
      });
      const created = get(name);
      if (created == null) {
        throw new Error(`Workflow run "${name}" was not created.`);
      }
      return created;
    },
    replaceSpec: () => {
      throw new Error("The Hub serves no PUT for workflow runs.");
    },
    remove: (name) => execution.removeWorkflowRun(name),
  };
};

// -------------------------------------------------------------- agent runs

/**
 * A test run's AgentRun: the CR its script builds, with its Agent by name,
 * its number as the display name and its added skills (`fromAgentTestRun`);
 * the encoding alone while it has no pod (Pending).
 */
export const toTestRunAgentRun = (run: MockAgentTestRun): ProposedAgentRun => {
  const encoded = fromAgentTestRun(run);
  const resource = found(() => observability.getAgentRunResource(run.id));
  if (resource == null) return encoded;
  return {
    ...resource,
    spec: {
      ...resource.spec,
      // The transcript's has the gateway it ran on, named or not.
      gateway: encoded.spec.gateway,
      agentRef: encoded.spec.agentRef,
      ...(encoded.spec.skillCards != null
        ? { skillCards: encoded.spec.skillCards }
        : {}),
    },
  };
};

/** Test runs and stage AgentRuns as AgentRuns. */
export const agentRunStore = (
  options: HubResourceOptions
): HubResourceStore<ProposedAgentRun> => {
  const encodeTestRun = (run: MockAgentTestRun) =>
    servedAgentRun(toTestRunAgentRun(run), options);
  return {
    list: () => [
      ...catalog.listAgentTestRuns().map(encodeTestRun),
      ...observability
        .listStageAgentRunResources()
        .map((run) => servedAgentRun(run, options)),
    ],
    get: (name) => {
      const testRun = catalog.getAgentTestRun(name);
      if (testRun != null) return encodeTestRun(testRun);
      const stageRun = found(() => observability.getAgentRunResource(name));
      return stageRun && servedAgentRun(stageRun, options);
    },
    create: (resource) => {
      const { applicationId, targetBranch, ...request } =
        toAgentTestRunRequestOf(resource);
      // A run that pushes nothing (`agentTestRunNoPush`) has no branch.
      const isNoPush = isNoPushRun(resource.spec.env);
      return encodeTestRun(
        catalog.startAgentTestRun(
          {
            ...request,
            ...(Number.isInteger(applicationId) ? { applicationId } : {}),
            ...(targetBranch != null && !isNoPush ? { targetBranch } : {}),
          },
          nameOf(resource)
        )
      );
    },
    replaceSpec: () => {
      throw new Error("The Hub serves no PUT for agent runs.");
    },
    remove: (name) => {
      db.agentTestRuns = db.agentTestRuns.filter((run) => run.id !== name);
    },
  };
};

// --------------------------------------------------------------- handlers

const H = HUB_AGENTIC_PATHS;

/** Every handler of a collection but the ones for `method` on `path`. */
const withoutRoute = (
  handlers: HttpHandler[],
  method: string,
  path: string
): HttpHandler[] =>
  handlers.filter(
    ({ info }) => !(info.method === method && info.path === path)
  );

/**
 * The execution routes the Hub serves (`agentic` group): workflows,
 * workflow runs and agent runs. `proposed` serves and accepts the proposed
 * fields (`agentic-proposed` is on too).
 */
export const executionResourceHandlers = (
  options: HubResourceOptions
): HttpHandler[] => [
  ...hubResourceHandlers(H.workflows, WORKFLOW_KIND, workflowStore, options),
  ...withoutRoute(
    hubResourceHandlers(
      H.workflowRuns,
      WORKFLOW_RUN_KIND,
      workflowRunStore(options),
      options
    ),
    "PUT",
    `${H.workflowRuns}/:name`
  ),
  ...withoutRoute(
    hubResourceHandlers(
      H.agentRuns,
      AGENT_RUN_KIND,
      agentRunStore(options),
      options
    ),
    "PUT",
    `${H.agentRuns}/:name`
  ),
];
