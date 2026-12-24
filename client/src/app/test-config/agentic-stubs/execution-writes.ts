/**
 * MSW handlers for the Hub's writes of plans and runs. Each write is logged for
 * `recordAgenticWrites`, converted back to the type that the UI works with. A
 * start is logged once for each application, as it is one request for each.
 * Stage decisions, cancels and the workflow of a target profile use proposed
 * routes (`PROPOSED_AGENTIC_PATHS`).
 */
import type { JsonBodyType } from "msw";
import { type HttpHandler, HttpResponse } from "msw/http";

import { toAgentTestRun, toMigrationPlan } from "@app/agentic/adapters";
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
import {
  fromAgentTestRun,
  fromMigrationPlan,
  toAgentTestRunRequestOf,
  toMigrationPlanRequestOf,
  toWorkflowRunStartOf,
} from "@mocks/stub-new-work/agentic/crd/execution-inverse";

import { answer, bodyOf, log, noContent, respond } from "./config-writes";
import { currentGraph, recording } from "./fixture-graph";
import { handler } from "./replies";

/** The operations of each execution write group, for its log. */
const EXECUTION_OPERATIONS = {
  agentTestRuns: ["start"],
  plans: ["create", "update", "delete", "assign", "unassign"],
  planRuns: ["decide", "delete", "cancel"],
  applicationMigrations: ["start"],
} as const;

export type ExecutionWriteGroup = keyof typeof EXECUTION_OPERATIONS;

const created = (object: (reply: unknown) => object) => (reply: unknown) =>
  HttpResponse.json(object(reply) as JsonBodyType, { status: 201 });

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
 * A new stage is logged without an id, and exclusions that the write removes as
 * an empty list.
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

const planHandlers = (): HttpHandler[] => [
  handler("post", H.workflows, async ({ request }) => {
    if (recording("plans") == null) return undefined;
    const body = await bodyOf<ProposedWorkflow>(request);
    const payload = createdPlan(body);
    log("plans", "create", payload);
    return respond(
      await answer("plans", "create", payload),
      created((reply) =>
        isObject(reply)
          ? fromMigrationPlan({ ...toMigrationPlan(body), ...reply })
          : body
      )
    );
  }),
  handler("put", `${H.workflows}/:name`, async ({ params, request }) => {
    if (recording("plans") == null) return undefined;
    const name = String(params.name);
    const payload = updatedPlan(await bodyOf<ProposedWorkflow>(request), name);
    log("plans", "update", payload);
    return respond(await answer("plans", "update", payload), noContent);
  }),
  handler("delete", `${H.workflows}/:name`, async ({ params }) => {
    if (recording("plans") == null) return undefined;
    const name = String(params.name);
    log("plans", "delete", name);
    return respond(await answer("plans", "delete", name), noContent);
  }),
  handler("put", P.targetProfileWorkflow, async ({ params, request }) => {
    if (recording("plans") == null) return undefined;
    const { name } = await bodyOf<TargetProfileWorkflowRequest>(request);
    const payload = {
      archetypeId: Number(params.id),
      targetProfileId: Number(params.profile),
      planId: name,
    };
    log("plans", "assign", payload);
    return respond(await answer("plans", "assign", payload), noContent);
  }),
  handler("delete", P.targetProfileWorkflow, async ({ params, request }) => {
    if (recording("plans") == null) return undefined;
    const payload = {
      archetypeId: Number(params.id),
      targetProfileId: Number(params.profile),
      planId: new URL(request.url).searchParams.get("name") ?? "",
    };
    log("plans", "unassign", payload);
    return respond(await answer("plans", "unassign", payload), noContent);
  }),
];

// ------------------------------------------------------------ the runs

const testRunStart = () =>
  handler("post", H.agentRuns, async ({ request }) => {
    if (recording("agentTestRuns") == null) return undefined;
    const body = await bodyOf<ProposedAgentRun>(request);
    const payload = toAgentTestRunRequestOf(body);
    log("agentTestRuns", "start", payload);
    return respond(
      await answer("agentTestRuns", "start", payload),
      created((reply) => {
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

/** The characters the API server adds to a `generateName` prefix. */
const GENERATED_NAME_ALPHABET = "bcdfghjklmnpqrstvwxz2456789";

/**
 * The name the Hub gives a run created with `generateName`: the prefix and
 * 5 characters, here the `n`th of the test (so the same each run).
 */
const generatedName = (prefix: string, n: number) => {
  let suffix = "";
  for (let i = 0, rest = n; i < 5; i++) {
    suffix =
      GENERATED_NAME_ALPHABET[rest % GENERATED_NAME_ALPHABET.length] + suffix;
    rest = Math.floor(rest / GENERATED_NAME_ALPHABET.length);
  }
  return `${prefix}${suffix}`;
};

const migrationStart = () =>
  handler("post", H.workflowRuns, async ({ request }) => {
    if (recording("applicationMigrations") == null) return undefined;
    const body = await bodyOf<ProposedWorkflowRun>(request);
    const payload = toWorkflowRunStartOf(body);
    log("applicationMigrations", "start", payload);
    const { execution } = currentGraph();
    execution.createdWorkflowRuns += 1;
    const made =
      body.metadata.name ||
      generatedName(
        body.metadata.generateName ?? "",
        execution.createdWorkflowRuns
      );
    return respond(
      await answer("applicationMigrations", "start", payload),
      created((reply): ProposedWorkflowRun => {
        const name =
          (isObject(reply) ? (reply as { name?: string }).name : undefined) ??
          made;
        const { generateName: _generateName, ...metadata } = body.metadata;
        return {
          ...body,
          metadata: { ...metadata, name },
          status: { phase: "Pending" },
        };
      })
    );
  });

/** The application a start asks for before it creates the run. */
const startedApplication = () =>
  handler("get", "/hub/applications/:id", ({ params }) =>
    recording("applicationMigrations") != null
      ? HttpResponse.json({ id: Number(params.id) })
      : undefined
  );

/** A decision on a run's awaiting stage, logged as the run, stage and decision. */
const stageDecision = () =>
  handler("post", P.stageDecision, async ({ params, request }) => {
    if (recording("planRuns") == null) return undefined;
    const { decision } = await bodyOf<StageDecisionRequest>(request);
    const payload = {
      name: String(params.name),
      stageId: String(params.stage),
      decision,
    };
    log("planRuns", "decide", payload);
    return respond(await answer("planRuns", "decide", payload), noContent);
  });

const workflowRunDelete = () =>
  handler("delete", `${H.workflowRuns}/:name`, async ({ params }) => {
    if (recording("planRuns") == null) return undefined;
    const name = String(params.name);
    log("planRuns", "delete", name);
    return respond(await answer("planRuns", "delete", name), noContent);
  });

/** A cancel of a run, logged by name; 202 as the Hub cancels a task. */
const workflowRunCancel = () =>
  handler("put", P.workflowRunCancel, async ({ params }) => {
    if (recording("planRuns") == null) return undefined;
    const name = String(params.name);
    log("planRuns", "cancel", name);
    return respond(
      await answer("planRuns", "cancel", name),
      () => new HttpResponse(null, { status: 202 })
    );
  });

/** Every Hub write of the execution plane. */
export const executionWriteHandlers = (): HttpHandler[] => [
  ...planHandlers(),
  testRunStart(),
  migrationStart(),
  startedApplication(),
  stageDecision(),
  workflowRunDelete(),
  workflowRunCancel(),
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
