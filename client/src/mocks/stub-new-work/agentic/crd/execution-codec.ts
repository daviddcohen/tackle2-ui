/**
 * The execution plane of the mock as Hub resources, served with the Hub's
 * semantics (`hubResourceHandlers`): AgentWorkflows over the catalog's
 * plans, AgentWorkflowRuns over `execution.ts`'s plan runs, and AgentRuns
 * over the catalog's test runs and `observability.ts`'s stage agent runs. A
 * read encodes the domain entity with the inverse adapters
 * (`@app/agentic/adapters/execution-inverse`); a write decodes the resource
 * into what the catalog or `execution.ts` takes and checks there.
 *
 * - Workflows (plans): the resource name is the plan id, labelled
 *   Konveyor-managed; a create takes its id from `metadata.name` (its
 *   stages get the catalog's ids); a PUT replaces the spec (the name from
 *   the proposed `spec.displayName`, else kept). A delete succeeds also
 *   while runs or target profiles use the plan, as on the Hub. A stage
 *   is decoded strictly too: its proposed `displayName` and `skills` are
 *   a 400 without the proposed contract.
 * - Workflow runs: one per application of a plan run, labelled with the run
 *   (`konveyor.io/planrun`, the run's id) and the application. A seeded
 *   run's are named `run-{id}` (its first application) and
 *   `run-{id}-app-{application}`; a started run's keep the posted names.
 *   Each reports, per stage, its application's stage AgentRun (name, phase
 *   and times, `observability.applicationStageOf`); the first also the
 *   stage's session messages. A POST starts one application of the run its
 *   label names (`execution.startWorkflowRun`): the first one of a label
 *   creates the run, numbered and named `Run #{n}: {plan}`. No PUT, as on
 *   the Hub; a DELETE takes the application out of its run.
 * - AgentRuns: every stage AgentRun and every test run. A stage AgentRun is
 *   the CR `observability.ts` builds, read alone with its `apiVersion` and
 *   `kind` (the resource view shows it as it always has), its usage so far
 *   as the proposed `status.usage`. A test run's is
 *   that CR too, with its Agent by name (`spec.agentRef`), its number as
 *   the proposed `status.displayName` and its added skills as the proposed
 *   `spec.skillCards`. A POST starts a test run named `metadata.name`; no
 *   PUT; a DELETE removes a test run and leaves a stage AgentRun as it is
 *   (its workflow run owns it).
 * - The migration view of applications (`applicationMigrationsOf`): what
 *   a run tells is composed from each application's own workflow run, as
 *   the client composes it from the Hub's (`toApplicationMigrations`).
 * - The proposed fields are served only with the proposed contract
 *   (`agentic-proposed`): the display names and description, a stage's
 *   exclusions, a workflow run's target profile, archetype and exclusions,
 *   its stage times, decision, commits and session messages and its skills
 *   snapshot, and an AgentRun's display name, usage and skill cards.
 */
import { RestHandler, rest } from "msw";

import type {
  ApplicationMigrationMap,
  ApplicationMigrationView,
  EntityId,
} from "@app/agentic";
import { toApplicationMigrations } from "@app/agentic/adapters/application-migrations";
import {
  fromAgentTestRun,
  fromMigrationPlan,
  fromPlanRun,
  toAgentTestRunRequestOf,
  toMigrationPlanRequestOf,
  toWorkflowRunStartOf,
} from "@app/agentic/adapters/execution-inverse";
import type * as Crd from "@app/api/agentic/contract";
import type {
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
  ProposedWorkflowRunStageStatus,
} from "@app/api/agentic/proposed";
import { HUB_AGENTIC_PATHS } from "@app/api/rest/agentic/paths";

import * as catalog from "../catalog";
import { MockHttpError, db, isSeeded } from "../db";
import * as execution from "../execution";
import type { MockAgentTestRun, MockPlanRun } from "../fixtures";
import { getMockWorld } from "../mock-world";
import * as observability from "../observability";

import { found } from "./config-codec";
import {
  type HubResourceKind,
  type HubResourceOptions,
  type HubResourceStore,
  hubResourceHandlers,
  worldRead,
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
  keptSpecFields: ["guide", "params"],
  managedFilter: true,
  createLabels: { "konveyor.io/managed": "true" },
  seededKind: "plans",
};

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
  proposedSpecFields: ["targetProfile", "archetype", "skills"],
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
  proposedSpecFields: ["skillCards"],
  seededKind: "agentTestRuns",
};

// ------------------------------------------------------ proposed fields

/** `value` without the `keys` it has. */
const without = <T extends object>(value: T, keys: readonly string[]): T =>
  Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key))
  ) as T;

/** A workflow without the proposed display names, description and exclusions. */
const servedWorkflow = (
  workflow: ProposedWorkflow,
  { proposed }: HubResourceOptions
): ProposedWorkflow =>
  proposed
    ? workflow
    : {
        ...workflow,
        spec: {
          ...without(workflow.spec, ["displayName", "description"]),
          stages: workflow.spec.stages.map((stage) =>
            without(stage, ["displayName", "skills"])
          ),
        },
      };

const PROPOSED_STAGE_STATUS = [
  "displayName",
  "startTime",
  "completionTime",
  "awaitingDecision",
  "approvedAt",
  "commits",
  "sessionMessages",
];

/** A workflow run without the proposed spec and status fields. */
const servedWorkflowRun = (
  run: ProposedWorkflowRun,
  { proposed }: HubResourceOptions
): ProposedWorkflowRun =>
  proposed
    ? run
    : {
        ...run,
        spec: without(run.spec, ["targetProfile", "archetype", "skills"]),
        ...(run.status != null
          ? {
              status: {
                ...without(run.status, ["displayName", "skills"]),
                ...(run.status.stages != null
                  ? {
                      stages: run.status.stages.map((stage) =>
                        without(stage, PROPOSED_STAGE_STATUS)
                      ),
                    }
                  : {}),
              },
            }
          : {}),
      };

/** An AgentRun without the proposed skill cards, display name and usage. */
const servedAgentRun = (
  run: ProposedAgentRun,
  { proposed }: HubResourceOptions
): ProposedAgentRun =>
  proposed
    ? run
    : {
        ...run,
        spec: without(run.spec, ["skillCards"]),
        ...(run.status != null
          ? { status: without(run.status, ["displayName", "usage"]) }
          : {}),
      };

// -------------------------------------------------------------- workflows

const nameOf = (resource: { metadata: Crd.ObjectMeta }): EntityId =>
  resource.metadata.name ?? "";

/** Plans as AgentWorkflows (the plan id is the name). */
export const workflowStore = (
  options: HubResourceOptions
): HubResourceStore<ProposedWorkflow> => {
  const encode = (plan: ReturnType<typeof catalog.getPlan>) =>
    servedWorkflow(fromMigrationPlan(plan), options);
  return {
    list: () => catalog.listPlans().map(encode),
    get: (name) => {
      const plan = found(() => catalog.getPlan(name));
      return plan != null ? encode(plan) : undefined;
    },
    create: (workflow) =>
      encode(
        catalog.createPlan(toMigrationPlanRequestOf(workflow), nameOf(workflow))
      ),
    // The name: the proposed display name, else the current one (the
    // create-time annotation).
    replaceSpec: (name, spec) =>
      catalog.updatePlan(
        name,
        toMigrationPlanRequestOf({
          metadata: fromMigrationPlan(catalog.getPlan(name)).metadata,
          spec,
        })
      ),
    remove: (name) => catalog.deletePlan(name),
  };
};

// ----------------------------------------------------------- workflow runs

/**
 * A plan run as its AgentWorkflowRuns, one per application in run order
 * (`fromPlanRun`), with what each was posted with (`spec.gateway`,
 * `spec.params`). A stage that waits without saying since when (no agent
 * message) reports `awaitingDecision.since` empty, which reads back as
 * unknown, as the plan run has it.
 */
export const toWorkflowRuns = (run: MockPlanRun): ProposedWorkflowRun[] => {
  const served = execution.servedRun(run);
  const inputs = execution.workflowRunInputsOf(run.id);
  const stageIndex = (stageId: EntityId) =>
    served.stageRuns.findIndex((stage) => stage.stageId === stageId);
  return fromPlanRun(served, {
    workflowRunName: (application, index) =>
      execution.workflowRunNameOf(run.id, application.id, index),
    stageOf: (stage, index) =>
      observability.applicationStageOf(run, stageIndex(stage.stageId), index),
    agentRunName: (stage, _application, index) =>
      observability.stageAgentRunNameOf(
        served,
        stageIndex(stage.stageId),
        index
      ),
    sessionMessages: (stage) =>
      run.stageRuns[stageIndex(stage.stageId)]?.messages,
  }).map((workflowRun, index) => {
    const input = inputs.get(served.applications[index]?.id ?? NaN);
    const params = Object.entries(input?.params ?? {}).map(([name, value]) => ({
      name,
      value,
    }));
    return {
      ...workflowRun,
      spec: {
        ...workflowRun.spec,
        ...(input?.gateway ? { gateway: input.gateway } : {}),
        ...(params.length > 0 ? { params } : {}),
      },
      ...(workflowRun.status != null
        ? {
            status: {
              ...workflowRun.status,
              stages: workflowRun.status.stages?.map(
                (stage, at): ProposedWorkflowRunStageStatus =>
                  stage.awaitingDecision != null &&
                  served.stageRuns[at]?.awaitingSince == null
                    ? { ...stage, awaitingDecision: { since: "" } }
                    : stage
              ),
            },
          }
        : {}),
    };
  });
};

/**
 * An application's migration view with what its own workflow run tells
 * (`own`, composed from it): the run's phase, the stage it is at, whether
 * it waits for a decision and each stage's phase and end. In a run on
 * several applications one application can wait for a decision, or fail
 * a stage, that the others passed. The mock's decision and result stay
 * where the application's own run waits or succeeded, and a stage's
 * failure details where its own stage failed.
 */
const withOwnRun = (
  view: ApplicationMigrationView,
  own: ApplicationMigrationView
): ApplicationMigrationView => {
  const { currentStage: _stage, action, result, ...rest } = view;
  // The aggregate reads a run that waits for a decision as Running.
  const runPhase =
    own.runPhase === "AwaitingApproval" ? "Running" : own.runPhase;
  return {
    ...rest,
    ...(runPhase != null ? { runPhase } : {}),
    ...(own.currentStage != null ? { currentStage: own.currentStage } : {}),
    intervention: own.intervention,
    ...(own.intervention === "actionRequired" && action != null
      ? { action }
      : {}),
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
 * run tells composed from the application's own workflow run of its
 * latest plan run.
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
          runs: toWorkflowRuns(run),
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
      .flatMap(toWorkflowRuns)
      .map((run) => servedWorkflowRun(run, options));
  const get = (name: string) => list().find((run) => nameOf(run) === name);
  return {
    list,
    get,
    create: (resource) => {
      const name = nameOf(resource);
      const start = toWorkflowRunStartOf(resource);
      if (!Number.isInteger(start.applicationId)) {
        throw new MockHttpError(
          400,
          `${WORKFLOW_RUN_KIND.kind}.konveyor.io "${name}" is invalid: the run names no application (label konveyor.io/application or env APP_ID).`
        );
      }
      // `initial` hides the seeded workflows: a run of one finds none.
      if (
        getMockWorld().scenario === "initial" &&
        isSeeded("plans", start.workflowRef)
      ) {
        throw new MockHttpError(
          404,
          `agentworkflows.konveyor.io "${start.workflowRef}" not found`
        );
      }
      execution.startWorkflowRun({
        planRunId: start.planRunId,
        name,
        planId: start.workflowRef,
        applicationId: start.applicationId,
        targetBranch: start.targetBranch,
        ...(start.gateway != null ? { gateway: start.gateway } : {}),
        ...(start.params != null ? { params: start.params } : {}),
        ...(start.targetProfile !== undefined
          ? { targetProfileId: start.targetProfile?.id ?? null }
          : {}),
        ...(start.excludedSkills != null
          ? { excludedSkillIds: start.excludedSkills }
          : {}),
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
      agentRef: encoded.spec.agentRef,
      ...(encoded.spec.skillCards != null
        ? { skillCards: encoded.spec.skillCards }
        : {}),
    },
    status: {
      ...resource.status,
      ...(encoded.status?.displayName != null
        ? { displayName: encoded.status.displayName }
        : {}),
    },
  };
};

/** `spec.skillCards` is a list of `{ ref }`, as the Go decoder requires. */
const assertSkillCards = (spec: object) => {
  if (!("skillCards" in spec) || spec.skillCards === undefined) return;
  const { skillCards } = spec;
  if (
    !Array.isArray(skillCards) ||
    !skillCards.every(
      (card: unknown) =>
        card != null &&
        typeof card === "object" &&
        "ref" in card &&
        typeof card.ref === "string"
    )
  ) {
    throw new MockHttpError(
      400,
      'json: cannot unmarshal spec.skillCards: a list of { "ref": string } is expected'
    );
  }
};

/** The test runs the world shows: seeded ones are hidden in `initial`. */
const visibleTestRun = (name: string) => {
  const run = catalog.getAgentTestRun(name);
  return run != null &&
    !(getMockWorld().scenario === "initial" && isSeeded("agentTestRuns", name))
    ? run
    : undefined;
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
      assertSkillCards(resource.spec);
      const { applicationId, ...request } = toAgentTestRunRequestOf(resource);
      return encodeTestRun(
        catalog.startAgentTestRun(
          {
            ...request,
            ...(Number.isInteger(applicationId) ? { applicationId } : {}),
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
  handlers: RestHandler[],
  method: string,
  path: string
): RestHandler[] =>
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
): RestHandler[] => {
  const agentRuns = agentRunStore(options);
  return [
    ...hubResourceHandlers(
      H.workflows,
      WORKFLOW_KIND,
      workflowStore(options),
      options
    ),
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
    // An AgentRun reads as `observability.ts` builds it, `apiVersion` and
    // `kind` included: the resource view shows a stage AgentRun as it
    // always has.
    rest.get(
      `${H.agentRuns}/:name`,
      worldRead((req) => {
        const name = String(req.params.name);
        const run =
          catalog.getAgentTestRun(name) != null
            ? visibleTestRun(name)
            : found(() => observability.getAgentRunResource(name));
        if (run == null) {
          throw new MockHttpError(
            404,
            `${AGENT_RUN_KIND.plural}.konveyor.io "${name}" not found`
          );
        }
        return servedAgentRun(
          "agent" in run ? toTestRunAgentRun(run) : run,
          options
        );
      })
    ),
    ...withoutRoute(
      withoutRoute(
        hubResourceHandlers(H.agentRuns, AGENT_RUN_KIND, agentRuns, options),
        "PUT",
        `${H.agentRuns}/:name`
      ),
      "GET",
      `${H.agentRuns}/:name`
    ),
  ];
};
