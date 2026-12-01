/**
 * The Hub reads of the execution plane, answered from the fixture graph
 * (`fixture-graph.ts`) through the inverse adapters
 * (`@app/agentic/adapters/execution-inverse`), as the Hub would hold the
 * domain fixtures.
 *
 * Each read group has a primary route, where its fixture is resolved (a
 * fixture function is called once per request there):
 * - `plans`: the AgentWorkflows list and each by name, stages in `order`;
 * - `planRuns` and `stageAgentRuns`: the AgentWorkflowRuns list, one per
 *   application of each plan run, its stages naming the stage AgentRuns;
 *   stage agent runs without a plan run get a batch of their own. A stage
 *   AgentRun is then read by name, and that read is what a failed or held
 *   `stageAgentRuns` fails or holds (the workflow runs name an AgentRun
 *   for each started stage then);
 * - `agentTestRuns`: the AgentRuns list; `agentRunResources`: the AgentRun
 *   by name, over the stage or test AgentRun it names;
 * - `agentRunTranscripts`, `agentRunLogs`, `planSkillsResolve` and
 *   `applicationMigrations`: their proposed routes.
 * The joins are made from what the fixtures give, as the configuration
 * reads do: the migration paths from the plans, a plan's run count from
 * the plan runs (or, without them, placeholder runs as many as each plan's
 * `runCount`), the workflows a plan run names when no plans are stubbed,
 * and the Hub applications the fixtures name (`/hub/applications`, unless
 * the test serves that list itself). A join waits for the fixture
 * functions of the groups it reads that are still answering.
 *
 * What the Hub keeps elsewhere than the domain: a failed stage's `output`
 * is the stop reason of its AgentRun; an awaiting stage without
 * `awaitingSince` waits since an empty time (the client reads none).
 */
import type { DefaultBodyType, RestContext, RestHandler } from "msw";

import type {
  AgentTestRun,
  HubRef,
  MigrationPlan,
  PlanRun,
  RunStatus,
  StageAgentRun,
  StageRun,
} from "@app/agentic";
import { PLAN_RUN_LABEL, aggregateStatus } from "@app/agentic/adapters";
import {
  fromAgentTestRun,
  fromApplicationMigrations,
  fromMigrationPaths,
  fromMigrationPlan,
  fromPlanRun,
  fromStageAgentRun,
} from "@app/agentic/adapters/execution-inverse";
import { capabilities } from "@app/agentic/capabilities";
import {
  APPLICATION_LABEL,
  type AgentRunPhase,
  RUN_ENV,
} from "@app/api/agentic/contract";
import type {
  ProposedAgentRun,
  ProposedWorkflow,
  ProposedWorkflowRun,
  ProposedWorkflowRunStageStatus,
} from "@app/api/agentic/proposed";
import {
  HUB_AGENTIC_PATHS as H,
  PROPOSED_AGENTIC_PATHS as P,
} from "@app/api/rest/agentic/paths";

import {
  NOT_STUBBED,
  anyStubbed,
  currentGraph,
  knownData,
  recording,
  resolveGroup,
  settled,
  topLayer,
} from "./fixture-graph";
import { betweenTests } from "./held";
import {
  AgenticError,
  type Res,
  failure,
  handler,
  isStubHandler,
} from "./replies";

const API_VERSION = "konveyor.io/v1alpha1";

const listed = (kind: string, objects: object[]) =>
  objects.map((object) => ({ apiVersion: API_VERSION, kind, ...object }));

const json = (res: Res, ctx: RestContext, body: unknown) =>
  res(ctx.json(body as DefaultBodyType));

const notFound = (resource: string, name: string) =>
  new AgenticError(404, `${resource}.konveyor.io "${name}" not found`);

/** True when the test stubbed a read or records one of `groups`. */
const answers = (...groups: string[]) =>
  anyStubbed() || groups.some((group) => recording(group) != null);

const toPhase = (status: RunStatus): AgentRunPhase =>
  status === "AwaitingApproval" ? "Running" : status;

const uniqueBy = <T>(items: T[], key: (item: T) => string) => [
  ...new Map(items.map((item) => [key(item), item])).values(),
];

// --------------------------------------------------------------- plans

/** The plans as far as known: the fixture, else what plan runs name. */
const knownPlans = (): MigrationPlan[] =>
  knownData("plans") ?? referencedPlans();

/** The plans the plan runs name, from what each run shows of its plan. */
const referencedPlans = (): MigrationPlan[] =>
  uniqueBy(knownData("planRuns") ?? [], (run) => String(run.planId))
    .filter((run) => String(run.planId) !== "")
    .map(
      (run): MigrationPlan => ({
        id: run.planId,
        name: run.planName,
        description: "",
        stages: run.stageRuns.map((stage) => ({
          id: stage.stageId,
          name: stage.name,
          agent: stage.agent,
          instructions: stage.instructions,
          requiresApproval: stage.requiresApproval,
          order: stage.order,
        })),
      })
    );

/** A plan as the Hub holds it: its stages in workflow order. */
/**
 * A plan fixture as its AgentWorkflow. Without `entityDescriptions` the
 * Hub stores no description, so none is served: a plan update copies the
 * spec it read, as on the Hub.
 */
const toWorkflow = (plan: MigrationPlan) =>
  fromMigrationPlan({
    ...plan,
    description: capabilities.entityDescriptions ? plan.description : "",
    stages: [...plan.stages].sort((a, b) => a.order - b.order),
  });

const noteWorkflows = (workflows: ProposedWorkflow[]) => {
  for (const workflow of workflows) {
    currentGraph().execution.workflows.set(
      workflow.metadata.name ?? "",
      workflow
    );
  }
};

const workflowsList = async (res: Res, ctx: RestContext) => {
  const data = await resolveGroup("plans", {});
  if (data instanceof AgenticError) return failure(res, ctx, data);
  if (data === NOT_STUBBED && !answers("plans")) return undefined;
  // The plans a plan run fixture function names are known once it answered.
  if (data === NOT_STUBBED) await settled("planRuns");
  const workflows = (data === NOT_STUBBED ? referencedPlans() : data).map(
    toWorkflow
  );
  noteWorkflows(workflows);
  return json(res, ctx, listed("AgentWorkflow", workflows));
};

const workflowByName = async (name: string, res: Res, ctx: RestContext) => {
  const data = await resolveGroup("plans", { id: name });
  if (data instanceof AgenticError) return failure(res, ctx, data);
  if (data === NOT_STUBBED && !answers("plans")) return undefined;
  if (data === NOT_STUBBED) await settled("planRuns");
  const plan = (data === NOT_STUBBED ? referencedPlans() : data).find(
    ({ id }) => String(id) === name
  );
  const workflow =
    plan != null
      ? toWorkflow(plan)
      : data === NOT_STUBBED && recording("plans") != null
        ? // The REST layer reads a workflow before it writes it.
          { metadata: { name }, spec: { stages: [] } }
        : undefined;
  if (workflow == null) {
    return failure(res, ctx, notFound("agentworkflows", name));
  }
  noteWorkflows([workflow]);
  return json(res, ctx, workflow);
};

/**
 * The migration paths, from the plans' own. When every plan of the plans
 * fixture leaves them out (a server that does not report them) the list
 * fails, so each plan reads as unknown; with some known, a plan without
 * them has none. Plans only plan runs name have none.
 */
const migrationPaths = async (res: Res, ctx: RestContext) => {
  if (!answers("plans", "applicationMigrations")) return undefined;
  await settled("plans");
  // Plans only plan runs name are known once those answered.
  if (knownData("plans") == null) await settled("planRuns");
  const plans = knownPlans();
  if (
    knownData("plans") != null &&
    plans.length > 0 &&
    plans.every(({ migrationPaths }) => migrationPaths === undefined)
  ) {
    return failure(res, ctx, new AgenticError(503));
  }
  return json(res, ctx, fromMigrationPaths(plans));
};

// ----------------------------------------------------------- plan runs

const stageAgentRunName = (
  run: PlanRun,
  stage: StageRun,
  application: HubRef
) => `${run.id}-${stage.stageId}-${application.id}`;

/** What one workflow run list serves: the runs and the stage AgentRuns. */
interface Served {
  runs: ProposedWorkflowRun[];
  agentRuns: Map<string, ProposedAgentRun>;
}

/** The AgentRun of a failed stage that no stage agent run gives. */
const failedStageRun = (
  run: PlanRun,
  stage: StageRun,
  application: HubRef,
  workflowRunName: string
): ProposedAgentRun =>
  fromStageAgentRun(
    {
      name: stageAgentRunName(run, stage, application),
      runId: run.id,
      stageId: stage.stageId,
      application,
      phase: stage.status,
      containers: [],
      ...(stage.startedAt != null ? { startedAt: stage.startedAt } : {}),
      ...(stage.completedAt != null ? { completedAt: stage.completedAt } : {}),
    },
    { workflowRunName, agentRef: stage.agent.id }
  );

/**
 * A failed stage's output as its AgentRun's stop reason, unless the agent
 * run gives its own (`failureReason`).
 */
const withOutput = (
  agentRun: ProposedAgentRun,
  stage: StageRun
): ProposedAgentRun =>
  stage.status === "Failed" && stage.output
    ? {
        ...agentRun,
        status: {
          ...agentRun.status,
          phase: "Failed",
          terminationData: {
            ...agentRun.status?.terminationData,
            stopReason:
              agentRun.status?.terminationData?.stopReason ?? stage.output,
          },
        },
      }
    : agentRun;

/**
 * One plan run's workflow runs, with the stage agent runs it has: each
 * application's part of a stage is its own part (`applicationStatuses`)
 * when the stage gives one, else takes its agent run's phase when those
 * phases add up to the stage status, else the stage status. A part names
 * its agent run's AgentRun; without one, a failed part with the stage's
 * `output` names one that carries it, and with `nameStarted` (the stage
 * agent runs group fails or holds, so those reads must too) every started
 * part names one.
 */
const encodePlanRun = (
  run: PlanRun,
  agentRuns: StageAgentRun[],
  nameStarted: boolean,
  served: Served
) => {
  // A run on no application still has a workflow run, with no application
  // (an id that is not a number reads as none).
  const applications: HubRef[] =
    run.applications.length > 0 ? run.applications : [{ id: NaN, name: "" }];
  const own = agentRuns.filter(({ runId }) => String(runId) === run.id);
  const matchOf = (stage: StageRun, index: number) =>
    own.find(
      (agentRun) =>
        String(agentRun.stageId) === String(stage.stageId) &&
        (agentRun.application != null
          ? agentRun.application.id === applications[index]?.id
          : index === 0)
    );
  const statusOf = (stage: StageRun, index: number): RunStatus => {
    // A stage that tells its applications apart gives each its own part.
    const part = stage.applicationStatuses?.find(
      ({ applicationId }) => applicationId === applications[index]?.id
    );
    if (part != null) return part.status;
    const phases = applications.map(
      (_, at) => matchOf(stage, at)?.phase ?? stage.status
    );
    return aggregateStatus(phases) === stage.status
      ? phases[index]
      : stage.status;
  };
  const named = new Map<string, { stage: StageRun; index: number }>();
  // The Hub keeps a run's stages in workflow order.
  const stageRuns = [...run.stageRuns].sort((a, b) => a.order - b.order);
  const workflowRuns = fromPlanRun(
    { ...run, applications, stageRuns },
    {
      stageOf: (stage, index) => ({
        status: statusOf(stage, index),
        startedAt: stage.startedAt,
        completedAt: stage.completedAt,
      }),
      agentRunName: (stage, application, index) => {
        const status = statusOf(stage, index);
        const name =
          matchOf(stage, index)?.name ??
          ((nameStarted && status !== "Pending") ||
          (status === "Failed" && stage.output)
            ? stageAgentRunName(run, stage, application)
            : undefined);
        if (name != null) named.set(name, { stage, index });
        return name;
      },
    }
  );
  workflowRuns.forEach((workflowRun, index) => {
    const workflowRunName = workflowRun.metadata.name ?? "";
    workflowRun.status?.stages?.forEach((part) => {
      const stage = run.stageRuns.find(
        ({ stageId }) => String(stageId) === part.name
      );
      if (stage == null) return;
      const match = matchOf(stage, index);
      if (match?.liveMessages != null) {
        part.sessionMessages = match.liveMessages;
      }
      // A stage that does not say since when it waits.
      if (part.awaitingDecision != null && stage.awaitingSince == null) {
        part.awaitingDecision = { since: "" };
      }
      if (part.agentRunName == null || !named.has(part.agentRunName)) return;
      const status = statusOf(stage, index);
      const agentRun =
        match != null
          ? fromStageAgentRun(match, {
              workflowRunName,
              agentRef: stage.agent.id,
            })
          : status === "Failed" && stage.output
            ? failedStageRun(run, stage, applications[index], workflowRunName)
            : undefined;
      if (agentRun == null) return;
      served.agentRuns.set(
        part.agentRunName,
        status === "Failed" ? withOutput(agentRun, stage) : agentRun
      );
    });
  });
  served.runs.push(...workflowRuns);
};

/**
 * The batch of stage agent runs no plan run of the fixture has: one
 * workflow run per application (one without an application when the agent
 * runs name none), the stages in the order the agent runs first give them.
 */
const encodeAgentRunBatch = (
  runId: string,
  agentRuns: StageAgentRun[],
  served: Served
) => {
  const applications = uniqueBy(agentRuns, (agentRun) =>
    String(agentRun.application?.id ?? "")
  ).map(({ application }) => application);
  const stageIds = uniqueBy(agentRuns, (agentRun) =>
    String(agentRun.stageId)
  ).map(({ stageId }) => String(stageId));
  applications.forEach((application) => {
    const name =
      application != null ? `${runId}-${application.id}` : `${runId}`;
    const mine = agentRuns.filter(
      (agentRun) => agentRun.application?.id === application?.id
    );
    const stages = stageIds.map((stageId): ProposedWorkflowRunStageStatus => {
      const agentRun = mine.find((run) => String(run.stageId) === stageId);
      if (agentRun == null) return { name: stageId, phase: "Pending" };
      served.agentRuns.set(
        agentRun.name,
        fromStageAgentRun(agentRun, { workflowRunName: name })
      );
      return {
        name: stageId,
        phase: toPhase(agentRun.phase),
        agentRunName: agentRun.name,
        ...(agentRun.startedAt != null
          ? { startTime: agentRun.startedAt }
          : {}),
        ...(agentRun.completedAt != null
          ? { completionTime: agentRun.completedAt }
          : {}),
        ...(agentRun.phase === "AwaitingApproval"
          ? { awaitingDecision: { since: agentRun.startedAt ?? "" } }
          : {}),
        ...(agentRun.liveMessages != null
          ? { sessionMessages: agentRun.liveMessages }
          : {}),
      };
    });
    served.runs.push({
      metadata: {
        name,
        labels: {
          [PLAN_RUN_LABEL]: runId,
          ...(application != null
            ? { [APPLICATION_LABEL]: String(application.id) }
            : {}),
        },
      },
      spec: {
        workflowRef: "",
        ...(application != null
          ? {
              env: [{ name: RUN_ENV.APP_ID, value: String(application.id) }],
            }
          : {}),
      },
      status: {
        phase: stages.some(({ phase }) => phase === "Running")
          ? "Running"
          : stages.some(({ phase }) => phase === "Failed")
            ? "Failed"
            : stages.every(({ phase }) => phase === "Succeeded")
              ? "Succeeded"
              : "Running",
        stages,
      },
    });
  });
};

/**
 * Placeholder runs, as many as each plan's `runCount`, for the run count
 * join when no plan runs are stubbed.
 */
const placeholderRuns = (): ProposedWorkflowRun[] =>
  (knownData("plans") ?? []).flatMap((plan) =>
    Array.from({ length: plan.runCount ?? 0 }, (_, index) => {
      const id = `${plan.id}-run-${index + 1}`;
      return {
        metadata: { name: id, labels: { [PLAN_RUN_LABEL]: id } },
        spec: { workflowRef: String(plan.id) },
        status: { phase: "Succeeded" as const, stages: [] },
      };
    })
  );

const workflowRunsList = async (res: Res, ctx: RestContext) => {
  const planRuns = await resolveGroup("planRuns", {});
  if (planRuns instanceof AgenticError) return failure(res, ctx, planRuns);
  // The stage agent runs are known here; their own reads (by name) are the
  // ones a hold or a failure of the group stops.
  const agentRuns = await resolveGroup(
    "stageAgentRuns",
    {},
    { skipPending: true }
  );
  if (
    planRuns === NOT_STUBBED &&
    !answers("planRuns", "applicationMigrations")
  ) {
    return undefined;
  }
  const { execution } = currentGraph();
  const held = topLayer("stageAgentRuns")?.kind === "pending";
  const failed = agentRuns instanceof AgenticError ? agentRuns : undefined;
  const stageRuns = Array.isArray(agentRuns) ? agentRuns : [];
  const served: Served = { runs: [], agentRuns: new Map() };
  const runs = planRuns === NOT_STUBBED ? [] : planRuns;
  runs.forEach((run) =>
    encodePlanRun(run, stageRuns, held || failed != null, served)
  );
  const runIds = new Set(runs.map(({ id }) => String(id)));
  const orphans = stageRuns.filter(({ runId }) => !runIds.has(String(runId)));
  uniqueBy(orphans, ({ runId }) => String(runId)).forEach(({ runId }) =>
    encodeAgentRunBatch(
      String(runId),
      orphans.filter((agentRun) => String(agentRun.runId) === String(runId)),
      served
    )
  );
  if (planRuns === NOT_STUBBED) served.runs.push(...placeholderRuns());
  execution.workflowRuns = new Map(
    served.runs.map((run) => [run.metadata.name ?? "", run])
  );
  execution.workflowRunReads += 1;
  execution.stageAgentRuns = served.agentRuns;
  execution.stageAgentRunNames = new Set(
    served.runs.flatMap((run) =>
      (run.status?.stages ?? []).flatMap(({ agentRunName }) =>
        agentRunName != null ? [agentRunName] : []
      )
    )
  );
  execution.stageAgentRunError = failed;
  return json(res, ctx, listed("AgentWorkflowRun", served.runs));
};

// ---------------------------------------------------------- agent runs

const agentRunsList = async (res: Res, ctx: RestContext) => {
  const data = await resolveGroup("agentTestRuns", {});
  if (data instanceof AgenticError) return failure(res, ctx, data);
  if (data === NOT_STUBBED && !answers("agentTestRuns")) return undefined;
  const runs = (data === NOT_STUBBED ? [] : data).map(fromAgentTestRun);
  const { execution } = currentGraph();
  execution.testRuns = new Map(
    runs.map((run) => [run.metadata.name ?? "", run])
  );
  return json(res, ctx, listed("AgentRun", runs));
};

/** The AgentRun a stage, a test run or a recorded start gives `name`. */
const agentRunOf = (name: string): ProposedAgentRun | undefined => {
  const { execution } = currentGraph();
  return (
    execution.stageAgentRuns.get(name) ??
    execution.testRuns.get(name) ??
    execution.createdAgentRuns.get(name) ??
    (knownData("agentTestRuns") ?? [])
      .filter((run: AgentTestRun) => run.id === name)
      .map(fromAgentTestRun)[0]
  );
};

const agentRunByName = async (name: string, res: Res, ctx: RestContext) => {
  const { execution } = currentGraph();
  if (execution.stageAgentRunNames.has(name)) {
    const top = topLayer("stageAgentRuns");
    if (top?.kind === "pending") {
      await top.released;
      if (betweenTests()) return res(ctx.status(503));
    }
    const { stageAgentRunError } = currentGraph().execution;
    if (stageAgentRunError != null) {
      return failure(res, ctx, stageAgentRunError);
    }
  }
  const resource = await resolveGroup("agentRunResources", { name });
  if (resource instanceof AgenticError) return failure(res, ctx, resource);
  const base = agentRunOf(name);
  if (resource !== NOT_STUBBED) {
    // The resource as the test gives it, over what the stage or test run
    // says; the run's own status (phase, usage, stop reason) stays.
    return json(
      res,
      ctx,
      base == null
        ? resource
        : {
            apiVersion: API_VERSION,
            kind: "AgentRun",
            ...base,
            ...resource,
            metadata: { ...base.metadata, ...resource.metadata },
            spec: { ...base.spec, ...resource.spec },
            status: { ...resource.status, ...base.status },
          }
    );
  }
  if (base != null) {
    return json(res, ctx, {
      apiVersion: API_VERSION,
      kind: "AgentRun",
      ...base,
    });
  }
  if (!answers("agentTestRuns")) return undefined;
  return failure(res, ctx, notFound("agentruns", name));
};

const numberParam = (value: string | null) =>
  value == null || value === "" ? 0 : Number(value);

/** UTF-8 length of a character, the unit of log offsets. */
const utf8Width = (codePoint: number) =>
  codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;

/** The text after its first `bytes` UTF-8 bytes. */
const afterUtf8Bytes = (text: string, bytes: number) => {
  let skipped = 0;
  let index = 0;
  for (const char of text) {
    if (skipped >= bytes) break;
    skipped += utf8Width(char.codePointAt(0) ?? 0);
    index += char.length;
  }
  return text.slice(index);
};

const transcript = async (
  name: string,
  offset: number,
  res: Res,
  ctx: RestContext
) => {
  const data = await resolveGroup("agentRunTranscripts", { name, offset });
  if (data === NOT_STUBBED) return undefined;
  if (data instanceof AgenticError) return failure(res, ctx, data);
  const { status, skipReason, lines = [], partial } = data;
  return res(
    // The Hub answers "no recording" with a 404.
    ctx.status(status === "none" ? 404 : 200),
    ctx.set({
      "Content-Type": "application/x-ndjson",
      "X-Transcript-Status": status,
      ...(skipReason != null ? { "X-Transcript-Skip-Reason": skipReason } : {}),
    }),
    ctx.body(
      lines
        .slice(offset)
        .map((line) => `${line}\n`)
        .join("") + (offset <= lines.length ? (partial ?? "") : "")
    )
  );
};

const log = async (
  request: { name: string; container: string; offset: number },
  res: Res,
  ctx: RestContext
) => {
  const data = await resolveGroup("agentRunLogs", request);
  if (data === NOT_STUBBED) return undefined;
  if (data instanceof AgenticError) return failure(res, ctx, data);
  const fixture = data[request.container];
  // Nothing written yet (or no such container).
  if (fixture == null) return res(ctx.status(404));
  const saved = fixture.source === "saved" || fixture.complete === true;
  return res(
    ctx.set({
      "Content-Type": "text/plain; charset=utf-8",
      "X-Log-Source": saved ? "saved" : "live",
    }),
    ctx.body(afterUtf8Bytes(fixture.text, request.offset))
  );
};

// ------------------------------------------------------- the rest

/** The Hub applications the execution fixtures name, by id. */
const knownApplications = (): HubRef[] =>
  uniqueBy(
    [
      ...(knownData("planRuns") ?? []).flatMap((run) => [
        ...run.applications,
        ...(run.targetProfiles ?? []).map(({ application }) => application),
      ]),
      ...(knownData("stageAgentRuns") ?? []).flatMap(({ application }) =>
        application != null ? [application] : []
      ),
      ...(knownData("agentTestRuns") ?? []).flatMap(({ application }) =>
        application != null ? [application] : []
      ),
    ].filter(({ name }) => name !== "" && !name.startsWith("#")),
    ({ id }) => String(id)
  ).sort((a, b) => a.id - b.id);

/** True when the test serves the Hub applications list itself. */
const servesApplications = () =>
  (currentGraph().server?.listHandlers() ?? []).some((candidate) => {
    if (isStubHandler(candidate)) return false;
    const info = candidate.info as { method?: unknown; path?: unknown };
    return (
      String(info.method).toUpperCase() === "GET" &&
      typeof info.path === "string" &&
      /\/hub\/applications\/?$/.test(info.path)
    );
  });

const applications = async (res: Res, ctx: RestContext) => {
  if (servesApplications() || !anyStubbed()) return undefined;
  await settled("planRuns", "stageAgentRuns", "agentTestRuns");
  return json(res, ctx, knownApplications());
};

const applicationMigrations = async (
  applicationIds: number[],
  res: Res,
  ctx: RestContext
) => {
  const data = await resolveGroup("applicationMigrations", { applicationIds });
  if (data === NOT_STUBBED) return undefined;
  if (data instanceof AgenticError) return failure(res, ctx, data);
  const asked = Object.fromEntries(
    Object.entries(data).filter(([id]) => applicationIds.includes(Number(id)))
  );
  const names = new Map(knownApplications().map(({ id, name }) => [id, name]));
  return json(res, ctx, fromApplicationMigrations(asked, names));
};

/** Every Hub read of the execution plane. */
export const executionReadHandlers = (): RestHandler[] => [
  handler("get", H.workflows, (_req, res, ctx) => workflowsList(res, ctx)),
  handler("get", `${H.workflows}/:name`, (req, res, ctx) =>
    workflowByName(String(req.params.name), res, ctx)
  ),
  handler("post", P.workflowSkillsResolve, async (req, res, ctx) => {
    const data = await resolveGroup("planSkillsResolve", await req.json());
    if (data === NOT_STUBBED) return undefined;
    return data instanceof AgenticError
      ? failure(res, ctx, data)
      : json(res, ctx, data);
  }),
  handler("get", P.migrationPaths, (_req, res, ctx) =>
    migrationPaths(res, ctx)
  ),
  handler("get", H.workflowRuns, (_req, res, ctx) =>
    workflowRunsList(res, ctx)
  ),
  handler("get", H.agentRuns, (_req, res, ctx) => agentRunsList(res, ctx)),
  handler("get", `${H.agentRuns}/:name`, (req, res, ctx) =>
    agentRunByName(String(req.params.name), res, ctx)
  ),
  handler("get", P.agentRunTranscript, (req, res, ctx) =>
    transcript(
      String(req.params.name),
      numberParam(req.url.searchParams.get("offset")),
      res,
      ctx
    )
  ),
  handler("get", P.agentRunLogs, (req, res, ctx) =>
    log(
      {
        name: String(req.params.name),
        container: req.url.searchParams.get("container") ?? "",
        offset: numberParam(req.url.searchParams.get("offset")),
      },
      res,
      ctx
    )
  ),
  handler("get", P.applicationMigrations, (req, res, ctx) =>
    applicationMigrations(
      (req.url.searchParams.get("application") ?? "")
        .split(",")
        .filter((value) => value !== "")
        .map(Number),
      res,
      ctx
    )
  ),
  handler("get", "/hub/applications", (_req, res, ctx) =>
    applications(res, ctx)
  ),
];
