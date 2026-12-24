/**
 * MSW handlers for the Hub's reads of plans, runs, logs and transcripts. They
 * answer from the fixtures that a test stubs (`fixture-graph.ts`), converted to
 * the Hub's resources. What a test does not stub is filled in from the rest:
 * the plans and applications that the runs name, and placeholder runs for a
 * plan's `runCount`.
 *
 * A failure or a wait of `stageAgentRuns` applies to the read of one AgentRun,
 * not to the workflow runs.
 */
import type { JsonBodyType } from "msw";
import { HttpHandler, HttpResponse } from "msw/http";

import type {
  AgentTestRun,
  HubRef,
  MigrationPlan,
  PlanRun,
  ResolvePlanSkillsRequest,
  StageAgentRun,
  StageRun,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { APPLICATION_LABEL, RUN_ENV } from "@app/api/agentic/contract";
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
  fromAgentTestRun,
  fromApplicationMigrations,
  fromMigrationPaths,
  fromMigrationPlan,
  fromPlanRun,
  fromStageAgentRun,
  toAgentRunSkills,
  toPhase,
} from "@mocks/stub-new-work/agentic/crd/execution-inverse";

import {
  NOT_STUBBED,
  anyStubbed,
  currentGraph,
  knownData,
  recording,
  replyLayer,
  resolveGroup,
  settled,
  topLayer,
} from "./fixture-graph";
import { betweenTests } from "./held";
import { AgenticError, failure, handler, isStubHandler } from "./replies";

const API_VERSION = "konveyor.io/v1alpha1";

const listed = (kind: string, objects: object[]) =>
  objects.map((object) => ({ apiVersion: API_VERSION, kind, ...object }));

const json = (body: unknown) => HttpResponse.json(body as JsonBodyType);

const notFound = (resource: string, name: string) =>
  new AgenticError(404, `${resource}.konveyor.io "${name}" not found`);

/** True when the test stubbed a read or records one of `groups`. */
const answers = (...groups: string[]) =>
  anyStubbed() || groups.some((group) => recording(group) != null);

const uniqueBy = <T>(items: T[], key: (item: T) => string) => [
  ...new Map(items.map((item) => [key(item), item])).values(),
];

// --------------------------------------------------------------- plans

/** The plans as far as known: the fixture, else what plan runs name. */
const knownPlans = (): MigrationPlan[] =>
  knownData("plans") ?? referencedPlans();

/** The plans the plan runs name, from what each run shows of its plan. */
const referencedPlans = (): MigrationPlan[] =>
  uniqueBy(knownData("planRuns") ?? [], (run) => String(run.plan.id))
    .filter((run) => String(run.plan.id) !== "")
    .map((run): MigrationPlan => ({
      id: run.plan.id,
      name: run.plan.name,
      description: "",
      stages: run.stageRuns.map((stage) => ({
        id: stage.stageId,
        name: stage.name,
        agent: stage.agent,
        instructions: stage.instructions,
        requiresApproval: stage.requiresApproval,
        order: stage.order,
      })),
    }));

/**
 * Without `entityDescriptions` the Hub stores no description, so none is
 * served.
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

const workflowsList = async () => {
  const data = await resolveGroup("plans", {});
  if (data instanceof AgenticError) return failure(data);
  if (data === NOT_STUBBED && !answers("plans")) return undefined;
  // Without stubbed plans, the plans come from the plan runs.
  if (data === NOT_STUBBED) await settled("planRuns");
  const workflows = (data === NOT_STUBBED ? referencedPlans() : data).map(
    toWorkflow
  );
  noteWorkflows(workflows);
  return json(listed("AgentWorkflow", workflows));
};

const workflowByName = async (name: string) => {
  const data = await resolveGroup("plans", { id: name });
  if (data instanceof AgenticError) return failure(data);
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
    return failure(notFound("agentworkflows", name));
  }
  noteWorkflows([workflow]);
  return json(workflow);
};

/**
 * The migration paths of the plans. The read fails when plans are stubbed and
 * none has `migrationPaths`, so that they show as unknown.
 */
const migrationPaths = async () => {
  if (!answers("plans", "applicationMigrations")) return undefined;
  await settled("plans");
  // Without stubbed plans, the plans come from the plan runs.
  if (knownData("plans") == null) await settled("planRuns");
  const plans = knownPlans();
  if (
    knownData("plans") != null &&
    plans.length > 0 &&
    plans.every(({ migrationPaths }) => migrationPaths === undefined)
  ) {
    return failure(new AgenticError(503));
  }
  return json(fromMigrationPaths(plans));
};

// ----------------------------------------------------------- plan runs

const stageAgentRunName = (run: PlanRun, stage: StageRun) =>
  `${run.name}-${stage.stageId}`;

/** What one workflow run list serves: the runs and the stage AgentRuns. */
interface Served {
  runs: ProposedWorkflowRun[];
  agentRuns: Map<string, ProposedAgentRun>;
}

/** The skills a started stage of `run` got, by the run's own `skills`. */
const startedStageSkills = (run: PlanRun, stage: StageRun) =>
  stage.status !== "Pending"
    ? run.skills?.stages.find(({ stageId }) => stageId === stage.stageId)
        ?.skills
    : undefined;

/** The AgentRun of a stage that no stage agent run gives. */
const unlistedStageRun = (run: PlanRun, stage: StageRun): ProposedAgentRun =>
  fromStageAgentRun(
    {
      name: stageAgentRunName(run, stage),
      runId: run.name,
      stageId: stage.stageId,
      ...(run.application != null ? { application: run.application } : {}),
      phase: stage.status,
      containers: [],
      ...(stage.startedAt != null ? { startedAt: stage.startedAt } : {}),
      ...(stage.completedAt != null ? { completedAt: stage.completedAt } : {}),
    },
    { workflowRunName: run.name, agentRef: stage.agent.id }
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
 * Adds the workflow run of one plan run to `served`, with its stage AgentRuns.
 * A stage without a stubbed agent run gets one when it has skills, or an output
 * after a failure, to report. With `nameStarted`, every started stage names an
 * agent run, so that reading it can fail or wait.
 */
const encodePlanRun = (
  run: PlanRun,
  agentRuns: StageAgentRun[],
  nameStarted: boolean,
  served: Served
) => {
  const own = agentRuns.filter(({ runId }) => String(runId) === run.name);
  const matchOf = (stage: StageRun) =>
    own.find((agentRun) => String(agentRun.stageId) === String(stage.stageId));
  const agentRunNameOf = (stage: StageRun) =>
    matchOf(stage)?.name ??
    ((nameStarted && stage.status !== "Pending") ||
    (stage.status === "Failed" && stage.output) ||
    startedStageSkills(run, stage) != null
      ? stageAgentRunName(run, stage)
      : undefined);
  // The Hub keeps a run's stages in workflow order.
  const ordered: PlanRun = {
    ...run,
    stageRuns: [...run.stageRuns].sort((a, b) => a.order - b.order),
  };
  const workflowRun = fromPlanRun(ordered, {
    agentRunName: agentRunNameOf,
    sessionMessages: (stage) => matchOf(stage)?.liveMessages,
  });
  ordered.stageRuns.forEach((stage) => {
    const name = agentRunNameOf(stage);
    if (name == null) return;
    const match = matchOf(stage);
    const skills = startedStageSkills(run, stage);
    const base =
      match != null
        ? fromStageAgentRun(match, {
            workflowRunName: run.name,
            agentRef: stage.agent.id,
          })
        : (stage.status === "Failed" && stage.output) || skills != null
          ? unlistedStageRun(run, stage)
          : undefined;
    if (base == null) return;
    const agentRun =
      skills != null
        ? {
            ...base,
            status: { ...base.status, skills: toAgentRunSkills(skills) },
          }
        : base;
    served.agentRuns.set(
      name,
      stage.status === "Failed" ? withOutput(agentRun, stage) : agentRun
    );
  });
  served.runs.push(workflowRun);
};

/**
 * The workflow run for stage agent runs whose plan run is not stubbed. Its
 * stages are in the order of the agent runs.
 */
const encodeAgentRunsRun = (
  name: string,
  agentRuns: StageAgentRun[],
  served: Served
) => {
  const application = agentRuns.find(
    (agentRun) => agentRun.application != null
  )?.application;
  const stageIds = uniqueBy(agentRuns, (agentRun) =>
    String(agentRun.stageId)
  ).map(({ stageId }) => String(stageId));
  const stages = stageIds.map((stageId): ProposedWorkflowRunStageStatus => {
    const agentRun = agentRuns.find((run) => String(run.stageId) === stageId);
    if (agentRun == null) return { name: stageId, phase: "Pending" };
    served.agentRuns.set(
      agentRun.name,
      fromStageAgentRun(agentRun, { workflowRunName: name })
    );
    return {
      name: stageId,
      phase: toPhase(agentRun.phase),
      agentRunName: agentRun.name,
      ...(agentRun.startedAt != null ? { startTime: agentRun.startedAt } : {}),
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
      ...(application != null
        ? { labels: { [APPLICATION_LABEL]: String(application.id) } }
        : {}),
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
};

/**
 * Placeholder runs, as many as each plan's `runCount`, for the run count
 * join when no plan runs are stubbed.
 */
const placeholderRuns = (): ProposedWorkflowRun[] =>
  (knownData("plans") ?? []).flatMap((plan) =>
    Array.from({ length: plan.runCount ?? 0 }, (_, index) => {
      return {
        metadata: { name: `${plan.id}-run-${index + 1}` },
        spec: { workflowRef: String(plan.id) },
        status: { phase: "Succeeded" as const, stages: [] },
      };
    })
  );

/**
 * The workflow runs of the fixtures. Keeps the stage AgentRuns that they name
 * for the reads by name. Returns the failure when the plan runs fail, and
 * undefined when the test neither stubs a read nor records runs.
 */
const serveWorkflowRuns = async () => {
  const planRuns = await resolveGroup("planRuns", {});
  if (planRuns instanceof AgenticError) return failure(planRuns);
  // A failure or a wait of `stageAgentRuns` applies to the read of one
  // AgentRun, not here.
  const agentRunsLayer = replyLayer("stageAgentRuns");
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
  const runNames = new Set(runs.map(({ name }) => name));
  const orphans = stageRuns.filter(({ runId }) => !runNames.has(String(runId)));
  uniqueBy(orphans, ({ runId }) => String(runId)).forEach(({ runId }) =>
    encodeAgentRunsRun(
      String(runId),
      orphans.filter((agentRun) => String(agentRun.runId) === String(runId)),
      served
    )
  );
  if (planRuns === NOT_STUBBED) served.runs.push(...placeholderRuns());
  execution.workflowRuns = new Map(
    served.runs.map((run) => [run.metadata.name ?? "", run])
  );
  execution.stageAgentRuns = served.agentRuns;
  execution.stageAgentRunNames = new Set(
    served.runs.flatMap((run) =>
      (run.status?.stages ?? []).flatMap(({ agentRunName }) =>
        agentRunName != null ? [agentRunName] : []
      )
    )
  );
  execution.stageAgentRunError = failed;
  execution.stageAgentRunsLayer = agentRunsLayer;
  return served.runs;
};

const workflowRunsList = async () => {
  const runs = await serveWorkflowRuns();
  return Array.isArray(runs) ? json(listed("AgentWorkflowRun", runs)) : runs;
};

const workflowRunByName = async (name: string) => {
  const runs = await serveWorkflowRuns();
  if (!Array.isArray(runs)) return runs;
  const run = runs.find((candidate) => candidate.metadata.name === name);
  return run != null
    ? json({
        apiVersion: API_VERSION,
        kind: "AgentWorkflowRun",
        ...run,
      })
    : failure(notFound("agentworkflowruns", name));
};

// ---------------------------------------------------------- agent runs

const agentRunsList = async () => {
  const data = await resolveGroup("agentTestRuns", {});
  if (data instanceof AgenticError) return failure(data);
  if (data === NOT_STUBBED && !answers("agentTestRuns")) return undefined;
  const runs = (data === NOT_STUBBED ? [] : data).map(fromAgentTestRun);
  const { execution } = currentGraph();
  execution.testRuns = new Map(
    runs.map((run) => [run.metadata.name ?? "", run])
  );
  return json(listed("AgentRun", runs));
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

/**
 * The stage AgentRun `name`, or its failure, as `stageAgentRuns` is stubbed
 * now: a test may stub it again after the workflow runs were read. A fixture
 * function is not called here, because a test may count its calls.
 */
const currentStageAgentRun = (
  name: string
): ProposedAgentRun | AgenticError | undefined => {
  const { execution } = currentGraph();
  const layer = replyLayer("stageAgentRuns");
  if (layer === execution.stageAgentRunsLayer) {
    return execution.stageAgentRunError ?? execution.stageAgentRuns.get(name);
  }
  if (layer?.kind === "reply" && layer.reply instanceof AgenticError) {
    return layer.reply;
  }
  const match = (knownData("stageAgentRuns") ?? []).find(
    (agentRun) => agentRun.name === name
  );
  if (match == null) return undefined;
  const workflowRunName = String(match.runId);
  const stage = execution.workflowRuns
    .get(workflowRunName)
    ?.status?.stages?.find(({ agentRunName }) => agentRunName === name);
  return fromStageAgentRun(match, {
    workflowRunName,
    agentRef: stage?.agentRef,
  });
};

const agentRunByName = async (name: string) => {
  let stageAgentRun: ProposedAgentRun | undefined;
  if (currentGraph().execution.stageAgentRunNames.has(name)) {
    const top = topLayer("stageAgentRuns");
    if (top?.kind === "pending") {
      await top.released;
      if (betweenTests()) return new HttpResponse(null, { status: 503 });
    }
    const current = currentStageAgentRun(name);
    if (current instanceof AgenticError) return failure(current);
    stageAgentRun = current;
  }
  const resource = await resolveGroup("agentRunResources", { name });
  if (resource instanceof AgenticError) return failure(resource);
  const base = stageAgentRun ?? agentRunOf(name);
  if (resource !== NOT_STUBBED) {
    // The resource as the test gives it, over what the stage or test run
    // says; the run's own status (phase, usage, stop reason) stays.
    return json(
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
    return json({
      apiVersion: API_VERSION,
      kind: "AgentRun",
      ...base,
    });
  }
  if (!answers("agentTestRuns")) return undefined;
  return failure(notFound("agentruns", name));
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

const transcript = async (name: string, offset: number) => {
  const data = await resolveGroup("agentRunTranscripts", { name, offset });
  if (data === NOT_STUBBED) return undefined;
  if (data instanceof AgenticError) return failure(data);
  const { status, skipReason, lines = [], partial } = data;
  return new HttpResponse(
    lines
      .slice(offset)
      .map((line) => `${line}\n`)
      .join("") + (offset <= lines.length ? (partial ?? "") : ""),
    {
      // The proposed route answers "no recording" with a 404.
      status: status === "none" ? 404 : 200,
      headers: {
        "Content-Type": "application/x-ndjson",
        "X-Transcript-Status": status,
        ...(skipReason != null
          ? { "X-Transcript-Skip-Reason": skipReason }
          : {}),
      },
    }
  );
};

/** The text after its first `count` lines. */
const afterLines = (text: string, count: number) =>
  text.split("\n").slice(count).join("\n");

const log = async (request: {
  name: string;
  container: string;
  offset: number;
  line?: number;
}) => {
  const data = await resolveGroup("agentRunLogs", request);
  if (data === NOT_STUBBED) return undefined;
  if (data instanceof AgenticError) return failure(data);
  const fixture = data[request.container];
  // Nothing written yet (or no such container).
  if (fixture == null) return new HttpResponse(null, { status: 404 });
  return new HttpResponse(
    request.line != null
      ? afterLines(fixture.text, request.line)
      : afterUtf8Bytes(fixture.text, request.offset),
    {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Log-Source": fixture.source ?? "live",
        "X-Log-Lines": String(fixture.text.split("\n").length - 1),
        ...(fixture.isNotRecorded ? { "X-Transcript-Status": "skipped" } : {}),
      },
    }
  );
};

// ------------------------------------------------------- the rest

/** The Hub applications the execution fixtures name, by id. */
const knownApplications = (): HubRef[] =>
  uniqueBy(
    [
      ...(knownData("planRuns") ?? []).flatMap(({ application }) =>
        application != null ? [application] : []
      ),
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
    if (isStubHandler(candidate) || !(candidate instanceof HttpHandler)) {
      return false;
    }
    const { info } = candidate;
    return (
      String(info.method).toUpperCase() === "GET" &&
      typeof info.path === "string" &&
      /\/hub\/applications\/?$/.test(info.path)
    );
  });

const applications = async () => {
  if (servesApplications() || !anyStubbed()) return undefined;
  await settled("planRuns", "stageAgentRuns", "agentTestRuns");
  return json(knownApplications());
};

const applicationMigrations = async (applicationIds: number[] | undefined) => {
  const data = await resolveGroup("applicationMigrations", { applicationIds });
  if (data === NOT_STUBBED) return undefined;
  if (data instanceof AgenticError) return failure(data);
  const asked = Object.fromEntries(
    Object.entries(data).filter(
      ([id]) => applicationIds == null || applicationIds.includes(Number(id))
    )
  );
  const names = new Map(knownApplications().map(({ id, name }) => [id, name]));
  return json(fromApplicationMigrations(asked, names));
};

/** Every Hub read of the execution plane. */
export const executionReadHandlers = (): HttpHandler[] => [
  handler("get", H.workflows, () => workflowsList()),
  handler("get", `${H.workflows}/:name`, ({ params }) =>
    workflowByName(String(params.name))
  ),
  handler("post", P.workflowSkillsResolve, async ({ request }) => {
    const data = await resolveGroup(
      "planSkillsResolve",
      (await request.json()) as ResolvePlanSkillsRequest
    );
    if (data === NOT_STUBBED) return undefined;
    return data instanceof AgenticError ? failure(data) : json(data);
  }),
  handler("get", P.migrationPaths, () => migrationPaths()),
  handler("get", H.workflowRuns, () => workflowRunsList()),
  handler("get", `${H.workflowRuns}/:name`, ({ params }) =>
    workflowRunByName(String(params.name))
  ),
  handler("get", H.agentRuns, () => agentRunsList()),
  handler("get", `${H.agentRuns}/:name`, ({ params }) =>
    agentRunByName(String(params.name))
  ),
  handler("get", P.agentRunTranscript, ({ params, request }) =>
    transcript(
      String(params.name),
      numberParam(new URL(request.url).searchParams.get("offset"))
    )
  ),
  handler("get", P.agentRunLogs, ({ params, request }) => {
    const { searchParams } = new URL(request.url);
    const line = searchParams.get("line");
    return log({
      name: String(params.name),
      container: searchParams.get("container") ?? "",
      offset: numberParam(searchParams.get("offset")),
      ...(line != null ? { line: Number(line) } : {}),
    });
  }),
  handler("get", P.applicationMigrations, ({ request }) =>
    applicationMigrations(
      new URL(request.url).searchParams
        .get("application")
        ?.split(",")
        .filter((value) => value !== "")
        .map(Number)
    )
  ),
  handler("get", "/hub/applications", () => applications()),
];
