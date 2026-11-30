/**
 * Direct calls to the MSW-mocked Hub API from inside the page (the service
 * worker only answers requests made by the page). Use these to set up or
 * inspect server state; assert user-visible behavior through the UI.
 */
import type { Page } from "@playwright/test";

import { expect } from "./fixtures";
import { type World, gotoWorld } from "./mock-world";

export interface ApiResponse<T = unknown> {
  status: number;
  body: T;
}

/** `fetch` from the page; `path` is relative to the Hub root (`/hub`). */
export const hubRequest = <T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown
): Promise<ApiResponse<T>> =>
  page.evaluate(
    async ({ method, url, body }) => {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = text;
      }
      return { status: response.status, body: parsed as T };
    },
    { method, url: `/hub${path}`, body }
  );

/** The Hub's agentic resources (`/hub/agentic`), and the proposed ones. */
export const HUB_AGENTIC_API = "/hub/agentic";

/** A Hub agentic resource, as the configuration plane serves it. */
export interface HubResource<Spec = Record<string, unknown>> {
  metadata: {
    name: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
  };
  spec: Spec;
}

/** Same as `hubRequest`, relative to `HUB_AGENTIC_API`. */
export const hubAgenticRequest = <T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown
) => hubRequest<T>(page, method, `/agentic${path}`, body);

/** GET of a Hub agentic route that must succeed; returns the body. */
export const hubAgenticGet = async <T>(page: Page, path: string) => {
  const response = await hubAgenticRequest<T>(page, "GET", path);
  expect(response.status, `GET ${HUB_AGENTIC_API}${path}`).toBe(200);
  return response.body;
};

// ------------------------------------------------------- execution plane

/** Label on every AgentWorkflowRun of one plan run: the plan run's id. */
export const PLAN_RUN_LABEL = "konveyor.io/planrun";
/** Label on a workflow run or an AgentRun: its application's id. */
export const APPLICATION_LABEL = "konveyor.io/application";

export interface WorkflowStage {
  name: string;
  displayName?: string;
  agentRef: string;
  instructions?: string;
  execution?: { mode?: string };
  skills?: { exclude?: { ref: string }[] };
}

/** An AgentWorkflow (a migration plan, named by its id). */
export type Workflow = HubResource<{
  displayName?: string;
  description?: string;
  stages: WorkflowStage[];
}>;

export interface StageSkillsGroup {
  application?: { id: number };
  skills: { skill: { id: string; name: string }; excluded: boolean }[];
}
export interface SkillsByStage {
  stages: StageSkillsGroup[];
  everyStage: StageSkillsGroup[];
}

export interface WorkflowRunStage {
  name: string;
  displayName?: string;
  phase?: string;
  agentRunName?: string;
  awaitingDecision?: { since: string };
  sessionMessages?: { role: string; content: string }[];
}

/** An AgentWorkflowRun: one application of a plan run. */
export interface WorkflowRun {
  metadata: { name: string; labels?: Record<string, string> };
  spec: {
    workflowRef: string;
    env?: { name: string; value: string }[];
    targetProfile?: { id: number } | null;
    skills?: { exclude?: { ref: string }[] };
  };
  status?: {
    displayName?: string;
    phase?: string;
    stages?: WorkflowRunStage[];
    skills?: SkillsByStage;
  };
}

/** One target profile of an archetype and the workflow it uses. */
export interface MigrationPathResource {
  archetype: { id: number; name: string };
  targetProfile: { id: number; name: string };
  workflow?: string;
  applications: { id: number; name: string }[];
}

/** A migration plan as the UI reads it from its workflow. */
export interface Plan {
  id: string;
  name: string;
  description: string;
  stages: {
    id: string;
    name: string;
    agent: { id: string };
    instructions: string;
    requiresApproval: boolean;
  }[];
  /** Every skill a stage excludes, by name. */
  excludedSkills: string[];
  operatorManaged: boolean;
  /** The target profiles that use the plan. */
  migrationPaths: Omit<MigrationPathResource, "workflow" | "applications">[];
  /** The applications of those target profiles. */
  applications: { id: number; name: string }[];
  /** Its plan runs, counted once per batch. */
  runCount: number;
}

/** A plan run: the workflow runs that share one `PLAN_RUN_LABEL`. */
export interface PlanRun {
  id: string;
  name: string;
  planId: string;
  /** Awaiting approval, Running, Failed, Succeeded or Pending, as a whole. */
  status: string;
  targetBranch: string;
  applications: { id: number }[];
  /** The stages, as the first application's workflow run reports them. */
  stageRuns: {
    stageId: string;
    name: string;
    status: string;
    messages?: { role: string }[];
  }[];
  /** The skills the run excludes (`spec.skills.exclude`). */
  excludedSkills: string[];
  /**
   * The skills snapshot: the stage groups of the first workflow run, the
   * every-stage groups of all of them.
   */
  skills?: SkillsByStage;
  /** Each application's workflow run, in list order. */
  workflowRuns: WorkflowRun[];
}

const TERMINAL = ["Succeeded", "Failed"];

const envOf = (run: WorkflowRun, name: string) =>
  run.spec.env?.find((variable) => variable.name === name)?.value;

const stageStatus = (stage: WorkflowRunStage) =>
  stage.awaitingDecision != null && !TERMINAL.includes(stage.phase ?? "")
    ? "AwaitingApproval"
    : (stage.phase ?? "Pending");

const runStatus = (run: WorkflowRun) =>
  (run.status?.stages ?? []).some(
    (stage) => stageStatus(stage) === "AwaitingApproval"
  )
    ? "AwaitingApproval"
    : (run.status?.phase ?? "Pending");

/** The status of a batch from its parts, as the plan runs list shows it. */
const batchStatus = (statuses: string[]) => {
  if (statuses.includes("AwaitingApproval")) return "AwaitingApproval";
  if (statuses.includes("Running")) return "Running";
  if (statuses.every((status) => status === "Pending")) return "Pending";
  if (statuses.some((status) => !TERMINAL.includes(status))) return "Running";
  return statuses.includes("Failed") ? "Failed" : "Succeeded";
};

/** The plan run a workflow run belongs to. */
export const planRunIdOf = (run: WorkflowRun) =>
  run.metadata.labels?.[PLAN_RUN_LABEL] || run.metadata.name;

/** Workflow runs grouped into plan runs, in list order. */
export const toPlanRuns = (runs: WorkflowRun[]): PlanRun[] => {
  const batches = new Map<string, WorkflowRun[]>();
  runs.forEach((run) =>
    batches.set(planRunIdOf(run), [
      ...(batches.get(planRunIdOf(run)) ?? []),
      run,
    ])
  );
  return [...batches.entries()].map(([id, batch]) => {
    const [first] = batch;
    return {
      id,
      name: first.status?.displayName || id,
      planId: first.spec.workflowRef,
      status: batchStatus(batch.map(runStatus)),
      targetBranch: envOf(first, "TARGET_BRANCH") ?? "",
      applications: batch.map((run) => ({
        id: Number(
          run.metadata.labels?.[APPLICATION_LABEL] ?? envOf(run, "APP_ID")
        ),
      })),
      stageRuns: (first.status?.stages ?? []).map((stage) => ({
        stageId: stage.name,
        name: stage.displayName || stage.name,
        status: stageStatus(stage),
        ...(stage.sessionMessages != null
          ? { messages: stage.sessionMessages }
          : {}),
      })),
      excludedSkills: (first.spec.skills?.exclude ?? []).map(({ ref }) => ref),
      ...(first.status?.skills != null
        ? {
            skills: {
              stages: first.status.skills.stages,
              everyStage: batch.flatMap(
                (run) => run.status?.skills?.everyStage ?? []
              ),
            },
          }
        : {}),
      workflowRuns: batch,
    };
  });
};

/** Every plan run, from `/hub/agentic/workflowruns`. */
export const readPlanRuns = async (page: Page) =>
  toPlanRuns(await hubAgenticGet<WorkflowRun[]>(page, "/workflowruns"));

/** One plan run; fails the test when it has no workflow run. */
export const readPlanRun = async (page: Page, id: string) => {
  const run = (await readPlanRuns(page)).find(
    (candidate) => candidate.id === id
  );
  expect(run, `plan run ${id}`).toBeDefined();
  return run!;
};

/** A workflow as a migration plan, joined with the paths and the runs. */
export const toPlan = (
  workflow: Workflow,
  paths: MigrationPathResource[],
  runs: WorkflowRun[]
): Plan => {
  const id = workflow.metadata.name;
  const used = paths.filter((path) => path.workflow === id);
  const applications = new Map(
    used.flatMap((path) =>
      path.applications.map((application) => [application.id, application])
    )
  );
  return {
    id,
    name:
      workflow.spec.displayName ||
      workflow.metadata.annotations?.["konveyor.io/display-name"] ||
      id,
    description: workflow.spec.description ?? "",
    stages: workflow.spec.stages.map((stage) => ({
      id: stage.name,
      name: stage.displayName || stage.name,
      agent: { id: stage.agentRef },
      instructions: stage.instructions ?? "",
      requiresApproval: stage.execution?.mode === "approve",
    })),
    excludedSkills: [
      ...new Set(
        workflow.spec.stages.flatMap((stage) =>
          (stage.skills?.exclude ?? []).map(({ ref }) => ref)
        )
      ),
    ],
    operatorManaged:
      workflow.metadata.labels?.["app.kubernetes.io/managed-by"] ===
      "agentic-controller-defaults",
    migrationPaths: used.map(({ archetype, targetProfile }) => ({
      archetype,
      targetProfile,
    })),
    applications: [...applications.values()].sort((a, b) =>
      a.name.localeCompare(b.name)
    ),
    runCount: new Set(
      runs.filter((run) => run.spec.workflowRef === id).map(planRunIdOf)
    ).size,
  };
};

/** Every migration plan: the workflows with their paths and run counts. */
export const readPlans = async (page: Page): Promise<Plan[]> => {
  const [workflows, paths, runs] = await Promise.all([
    hubAgenticGet<Workflow[]>(page, "/workflows?filter=managed:true"),
    hubAgenticGet<MigrationPathResource[]>(page, "/migrationpaths"),
    hubAgenticGet<WorkflowRun[]>(page, "/workflowruns"),
  ]);
  return workflows.map((workflow) => toPlan(workflow, paths, runs));
};

/** One migration plan, by its workflow name. */
export const readPlan = async (page: Page, id: string) => {
  const plan = (await readPlans(page)).find((candidate) => candidate.id === id);
  expect(plan, `migration plan ${id}`).toBeDefined();
  return plan!;
};

/** Saves workflow `id` with every stage excluding `skills` (the wizard's save). */
export const excludeSkillsOnPlan = async (
  page: Page,
  id: string,
  skills: string[]
) => {
  const workflow = await hubAgenticGet<Workflow>(page, `/workflows/${id}`);
  const saved = await hubAgenticRequest(page, "PUT", `/workflows/${id}`, {
    metadata: workflow.metadata,
    spec: {
      ...workflow.spec,
      stages: workflow.spec.stages.map((stage) => ({
        ...stage,
        skills: { exclude: skills.map((ref) => ({ ref })) },
      })),
    },
  });
  expect(saved.status, `PUT workflow ${id}`).toBe(204);
};

/** The migration view of an application (`/applicationmigrations`). */
export interface MigrationView {
  application: { id: number; name: string };
  configured: boolean;
  preflight?: string;
  runPhase?: string;
  intervention?: string;
  targetProfile?: { id: number; name: string };
  plan?: { id: string; name: string };
  planRun?: { id: string; name: string };
  migrationPaths?: {
    archetype: { id: number; name: string };
    targetProfile: { id: number; name: string };
    plan?: { id: string; name: string };
  }[];
}

/** The migration views of `applicationIds`, keyed by application id. */
export const readMigrationViews = async (
  page: Page,
  applicationIds: number[]
): Promise<Record<number, MigrationView>> => {
  const views = await hubAgenticGet<MigrationView[]>(
    page,
    `/applicationmigrations?application=${applicationIds.join(",")}`
  );
  return Object.fromEntries(views.map((view) => [view.application.id, view]));
};

let started = 0;

/**
 * Starts one application of a plan run through the Hub route, as the UI
 * does: a workflow run labelled with the plan run and the application. The
 * plan run is new unless `planRunId` names one. Resolves to the plan run id.
 */
export const startWorkflowRun = async (
  page: Page,
  {
    planId,
    applicationId,
    targetBranch = "main",
    targetProfile,
    planRunId = `${planId}-e2e${Date.now().toString(36)}${(started++).toString(36)}`,
  }: {
    planId: string;
    applicationId: number;
    targetBranch?: string;
    targetProfile?: { id: number } | null;
    planRunId?: string;
  }
) => {
  const created = await hubAgenticRequest<WorkflowRun>(
    page,
    "POST",
    "/workflowruns",
    {
      metadata: {
        name: `${planRunId}-${applicationId}`,
        labels: {
          [PLAN_RUN_LABEL]: planRunId,
          [APPLICATION_LABEL]: String(applicationId),
        },
      },
      spec: {
        workflowRef: planId,
        env: [
          { name: "APP_ID", value: String(applicationId) },
          { name: "TARGET_BRANCH", value: targetBranch },
        ],
        ...(targetProfile !== undefined ? { targetProfile } : {}),
      },
    }
  );
  expect(created.status, "POST /hub/agentic/workflowruns").toBe(201);
  return planRunId;
};

/**
 * Opens a light page in `world` and waits until the mock service worker
 * answers agentic requests with the world's status.
 */
export const bootMockApi = async (page: Page, world: World = {}) => {
  await gotoWorld(page, "/applications", world);
  await expect
    .poll(
      async () => (await hubAgenticRequest(page, "GET", "/skills")).status,
      { timeout: 20_000 }
    )
    .toBe(world.apiError ? 503 : 200);
};
