/**
 * The Hub writes of the execution plane, decoded back into the domain
 * payloads the tests read (`recordAgenticWrites`), through the inverse
 * adapters (`@app/agentic/adapters/execution-inverse`).
 *
 * - `plans`: AgentWorkflow create, update and delete
 *   (`toMigrationPlanRequestOf`), and the target profile's workflow
 *   (`assign`). A created plan's stages have no ids; an updated one keeps
 *   the id of each stage the workflow read before it had, and clearing its
 *   exclusions logs `excludedSkills: []`.
 * - `agentTestRuns.start`: the AgentRun create (`toAgentTestRunRequestOf`).
 * - `planRuns.approve`: a decision on each workflow run of the batch that
 *   awaits one, rebuilt into one `{ runId, stageId }` per stage between two
 *   workflow run list reads; `delete`: each workflow run deleted, by name.
 * - `applicationMigrations.decide`: a decision on the application's
 *   workflow run (`{ applicationId, decision }`); `start`: one workflow run
 *   per application, each logged as what it was started with
 *   (`toWorkflowRunStartOf`). The request is not rebuilt: which plan and
 *   target profile each application ran on is in those entries, the plan
 *   selection and the picks that led there are not on the wire.
 * A decision goes to `planRuns.approve` when that operation is expected,
 * else to `applicationMigrations.decide` when that group is recorded, else
 * (an approval) to `planRuns.approve` when that group is recorded.
 */
import type { RestContext, RestHandler } from "msw";

import {
  toAgentTestRun,
  toMigrationPlan,
  toPlanRunId,
  toRunApplication,
} from "@app/agentic/adapters";
import {
  fromAgentTestRun,
  fromMigrationPlan,
  toAgentTestRunRequestOf,
  toMigrationPlanRequestOf,
  toWorkflowRunStartOf,
} from "@app/agentic/adapters/execution-inverse";
import type {
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
  StageDecisionRequest,
  TargetProfileWorkflowRequest,
} from "@app/api/agentic/proposed";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
} from "@app/api/rest/agentic/paths";

import { type Outcome, answer, bodyOf, log, respond } from "./config-writes";
import { currentGraph, recording } from "./fixture-graph";
import { type Res, handler } from "./replies";

/** The operations of each execution write group, for its log. */
export const EXECUTION_OPERATIONS = {
  agentTestRuns: ["start"],
  plans: ["create", "update", "delete", "assign"],
  planRuns: ["approve", "delete"],
  applicationMigrations: ["start", "decide"],
} as const;

export type ExecutionWriteGroup = keyof typeof EXECUTION_OPERATIONS;

export const isExecutionWriteGroup = (
  group: string
): group is ExecutionWriteGroup => group in EXECUTION_OPERATIONS;

const noContent = (res: Res, ctx: RestContext) => () => res(ctx.status(204));

const created =
  (res: Res, ctx: RestContext, object: (reply: unknown) => object) =>
  (reply: unknown) =>
    res(ctx.status(201), ctx.json(object(reply)));

const isObject = (value: unknown): value is object =>
  value != null && typeof value === "object";

// --------------------------------------------------------------- plans

/** A plan create: its stages are new, so they have no ids yet. */
const createdPlan = (workflow: ProposedWorkflow) => {
  const request = toMigrationPlanRequestOf(workflow);
  return {
    ...request,
    stages: request.stages.map(({ id: _id, ...stage }) => stage),
  };
};

/**
 * A plan update: a stage keeps its id when the workflow read before the
 * write had it (a new stage's name is made up on the way), and exclusions
 * the workflow had and the update drops read as cleared.
 */
const updatedPlan = (workflow: ProposedWorkflow, name: string) => {
  const request = toMigrationPlanRequestOf(workflow);
  const before = currentGraph().execution.workflows.get(name);
  const stages = new Set((before?.spec.stages ?? []).map(({ name }) => name));
  const hadExclusions = (before?.spec.stages ?? []).some(
    ({ skills }) => (skills?.exclude ?? []).length > 0
  );
  return {
    id: name,
    ...request,
    stages: request.stages.map(({ id, ...stage }) =>
      id != null && stages.has(String(id)) ? { id, ...stage } : stage
    ),
    ...(request.excludedSkills == null && hadExclusions
      ? { excludedSkills: [] }
      : {}),
  };
};

const planHandlers = (): RestHandler[] => [
  handler("post", H.workflows, async (req, res, ctx) => {
    if (recording("plans") == null) return undefined;
    const body = await bodyOf<ProposedWorkflow>(req);
    const payload = createdPlan(body);
    log("plans", "create", payload);
    return respond(
      await answer("plans", "create", payload),
      res,
      ctx,
      created(res, ctx, (reply) =>
        isObject(reply)
          ? fromMigrationPlan({ ...toMigrationPlan(body), ...reply })
          : body
      )
    );
  }),
  handler("put", `${H.workflows}/:name`, async (req, res, ctx) => {
    if (recording("plans") == null) return undefined;
    const name = String(req.params.name);
    const payload = updatedPlan(await bodyOf<ProposedWorkflow>(req), name);
    log("plans", "update", payload);
    return respond(
      await answer("plans", "update", payload),
      res,
      ctx,
      noContent(res, ctx)
    );
  }),
  handler("delete", `${H.workflows}/:name`, async (req, res, ctx) => {
    if (recording("plans") == null) return undefined;
    const name = String(req.params.name);
    log("plans", "delete", name);
    return respond(
      await answer("plans", "delete", name),
      res,
      ctx,
      noContent(res, ctx)
    );
  }),
  handler("put", P.targetProfileWorkflow, async (req, res, ctx) => {
    if (recording("plans") == null) return undefined;
    const { name } = await bodyOf<TargetProfileWorkflowRequest>(req);
    const payload = {
      archetypeId: Number(req.params.id),
      targetProfileId: Number(req.params.profile),
      planId: name,
    };
    log("plans", "assign", payload);
    return respond(
      await answer("plans", "assign", payload),
      res,
      ctx,
      noContent(res, ctx)
    );
  }),
];

// ------------------------------------------------------------ the runs

const testRunStart = () =>
  handler("post", H.agentRuns, async (req, res, ctx) => {
    if (recording("agentTestRuns") == null) return undefined;
    const body = await bodyOf<ProposedAgentRun>(req);
    const payload = toAgentTestRunRequestOf(body);
    log("agentTestRuns", "start", payload);
    return respond(
      await answer("agentTestRuns", "start", payload),
      res,
      ctx,
      created(res, ctx, (reply) => {
        const run: ProposedAgentRun = isObject(reply)
          ? fromAgentTestRun({ ...toAgentTestRun(body), ...reply })
          : { ...body, status: { phase: "Pending" } };
        currentGraph().execution.createdAgentRuns.set(
          run.metadata.name ?? "",
          run
        );
        return run;
      })
    );
  });

const migrationStart = () =>
  handler("post", H.workflowRuns, async (req, res, ctx) => {
    if (recording("applicationMigrations") == null) return undefined;
    const body = await bodyOf<ProposedWorkflowRun>(req);
    const payload = toWorkflowRunStartOf(body);
    log("applicationMigrations", "start", payload);
    return respond(
      await answer("applicationMigrations", "start", payload),
      res,
      ctx,
      created(res, ctx, (reply): ProposedWorkflowRun => {
        const displayName = isObject(reply)
          ? (reply as { displayName?: string }).displayName
          : undefined;
        return {
          ...body,
          status: { phase: "Pending", ...(displayName ? { displayName } : {}) },
        };
      })
    );
  });

const expects = (group: string, op: string) =>
  recording(group)?.expected[op] !== undefined;

/** The operation a stage decision belongs to (see the module comment). */
const decisionOf = (
  decision: StageDecisionRequest["decision"]
): "approve" | "decide" | undefined => {
  const approval = decision === "approve" && recording("planRuns") != null;
  if (approval && expects("planRuns", "approve")) return "approve";
  if (recording("applicationMigrations") != null) return "decide";
  return approval ? "approve" : undefined;
};

const stageDecision = () =>
  handler("post", P.stageDecision, async (req, res, ctx) => {
    const { decision } = await bodyOf<StageDecisionRequest>(req);
    const op = decisionOf(decision);
    if (op == null) return undefined;
    const name = String(req.params.name);
    const stageId = String(req.params.stage);
    const { execution } = currentGraph();
    const run = execution.workflowRuns.get(name);
    if (op === "decide") {
      const payload = {
        applicationId:
          (run != null
            ? toRunApplication(run.metadata, run.spec.env)?.id
            : undefined) ?? NaN,
        decision,
      };
      log("applicationMigrations", "decide", payload);
      return respond(
        await answer("applicationMigrations", "decide", payload),
        res,
        ctx,
        noContent(res, ctx)
      );
    }
    const runId = run != null ? toPlanRunId(run) : name;
    const key = `${execution.workflowRunReads}:${runId}:${stageId}`;
    let outcome = execution.decisions.get(key) as Promise<Outcome> | undefined;
    if (outcome == null) {
      const payload = { runId, stageId };
      log("planRuns", "approve", payload);
      outcome = answer("planRuns", "approve", payload);
      execution.decisions.set(key, outcome);
    }
    return respond(await outcome, res, ctx, noContent(res, ctx));
  });

const workflowRunDelete = () =>
  handler("delete", `${H.workflowRuns}/:name`, async (req, res, ctx) => {
    if (recording("planRuns") == null) return undefined;
    const name = String(req.params.name);
    log("planRuns", "delete", name);
    return respond(
      await answer("planRuns", "delete", name),
      res,
      ctx,
      noContent(res, ctx)
    );
  });

/** Every Hub write of the execution plane. */
export const executionWriteHandlers = (): RestHandler[] => [
  ...planHandlers(),
  testRunStart(),
  migrationStart(),
  stageDecision(),
  workflowRunDelete(),
];

/** Records the writes of an execution group from now on. */
export const recordExecutionWrites = (
  group: ExecutionWriteGroup,
  expected: Record<string, unknown>
) => {
  const writes = Object.fromEntries(
    EXECUTION_OPERATIONS[group].map((op) => [op, [] as unknown[]])
  );
  currentGraph().recorded.set(group, { expected, log: writes });
  return writes;
};
