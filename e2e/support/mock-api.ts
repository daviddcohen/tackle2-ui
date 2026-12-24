/**
 * Direct calls to the MSW-mocked Hub API from inside the page (the service
 * worker only answers requests made by the page). Use these to set up or
 * inspect server state; assert user-visible behavior through the UI.
 */
import type { Page } from "@playwright/test";

import { expect } from "./fixtures";
import { type World, type WorldOptions, gotoWorld } from "./mock-world";

interface ApiResponse<T = unknown> {
  status: number;
  body: T;
}

/**
 * `fetch` from the page; `path` is relative to the Hub root (`/hub`). Waits
 * for the app first: it renders once the mock worker answers requests, and
 * before that the dev server answers them, with its HTML page and a 200.
 */
export const hubRequest = async <T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown
): Promise<ApiResponse<T>> => {
  await page.waitForFunction(
    () => (document.getElementById("root")?.childElementCount ?? 0) > 0
  );
  return page.evaluate(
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
};

/** The Hub's agentic resources (`/hub/agentic`), and the proposed ones. */
export const HUB_AGENTIC_API = "/hub/agentic";

/** A Hub agentic resource, as the configuration plane serves it. */
export interface HubResource<Spec = Record<string, unknown>> {
  /** On the items of a list only. */
  kind?: string;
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

/** Label on every plan run started together: the start's id. */
export const START_LABEL = "konveyor.io/launch";
/** Label on a workflow run or an AgentRun: its application's id. */
export const APPLICATION_LABEL = "konveyor.io/application";

/** An AgentWorkflow (a migration plan, named by its id). */
type Workflow = HubResource<{ displayName?: string; stages: object[] }>;

interface WorkflowRunStage {
  name: string;
  phase?: string;
  /** Proposed: the commits the stage pushed. */
  commits?: { hash: string; message: string }[];
}

/** An AgentWorkflowRun: one plan run. */
export interface WorkflowRun {
  metadata: {
    name: string;
    generateName?: string;
    labels?: Record<string, string>;
    creationTimestamp?: string;
  };
  spec: {
    workflowRef: string;
    gateway?: string;
    env?: { name: string; value: string }[];
    /** Proposed: the target profile its start sent, null for none. */
    targetProfile?: { id: number; name?: string } | null;
    /** Proposed: the archetype its start sent with the target profile. */
    archetype?: { id: number; name?: string };
    skills?: { exclude?: { ref: string }[] };
    /** Proposed: the skills every stage gets. */
    skillCards?: { ref: string; excluded?: boolean }[];
  };
  status?: {
    phase?: string;
    startTime?: string;
    stages?: WorkflowRunStage[];
  };
}

/**
 * A plan run as the Hub serves it: the facts of one AgentWorkflowRun read
 * off the resource, with nothing worked out (specs compare the UI with
 * these, not with a second copy of the UI's adapters).
 */
interface PlanRun {
  /** `metadata.name`: the run's identity and route. */
  name: string;
  /** `spec.workflowRef`: its plan's id. */
  planId: string;
  /** Its application's id (label, else `APP_ID`); none when it names none. */
  applicationId?: number;
  /** Its start label's value, when it has one. */
  startLabel?: string;
  /** `status.phase` ("Pending" before the controller sets one). */
  phase: string;
  /** Its `TARGET_BRANCH`. */
  targetBranch: string;
  /** `status.stages`, in the order the Hub lists them. */
  stages: {
    /** The stage's id (its name in the workflow). */
    name: string;
    /** `phase` ("Pending" when absent). */
    phase: string;
  }[];
  /** Proposed `spec.targetProfile`: absent when its start sent none. */
  targetProfile?: { id: number; name?: string } | null;
  /** The resource itself. */
  workflowRun: WorkflowRun;
}

const envOf = (run: WorkflowRun, name: string) =>
  run.spec.env?.find((variable) => variable.name === name)?.value;

/** The facts of one workflow run. */
const toPlanRun = (run: WorkflowRun): PlanRun => {
  const application =
    run.metadata.labels?.[APPLICATION_LABEL] ?? envOf(run, "APP_ID");
  const startLabel = run.metadata.labels?.[START_LABEL];
  return {
    name: run.metadata.name,
    planId: run.spec.workflowRef,
    ...(application != null ? { applicationId: Number(application) } : {}),
    ...(startLabel ? { startLabel } : {}),
    phase: run.status?.phase ?? "Pending",
    targetBranch: envOf(run, "TARGET_BRANCH") ?? "",
    stages: (run.status?.stages ?? []).map((stage) => ({
      name: stage.name,
      phase: stage.phase ?? "Pending",
    })),
    ...(run.spec.targetProfile !== undefined
      ? { targetProfile: run.spec.targetProfile }
      : {}),
    workflowRun: run,
  };
};

/** The facts of each workflow run, in list order. */
const toPlanRuns = (runs: WorkflowRun[]): PlanRun[] => runs.map(toPlanRun);

export const readPlanRuns = async (page: Page) =>
  toPlanRuns(await hubAgenticGet<WorkflowRun[]>(page, "/workflowruns"));

/** Plan run `name`, read by name; fails the test when there is none. */
export const readPlanRun = async (page: Page, name: string) =>
  toPlanRun(
    await hubAgenticGet<WorkflowRun>(
      page,
      `/workflowruns/${encodeURIComponent(name)}`
    )
  );

/** The id of the application named `name`; fails the test when there is none. */
const applicationIdOf = async (page: Page, name: string) => {
  const { body } = await hubRequest<{ id: number; name: string }[]>(
    page,
    "GET",
    "/applications"
  );
  const application = body.find((candidate) => candidate.name === name);
  expect(application, `application ${name}`).toBeDefined();
  return application!.id;
};

/**
 * The name of the one run of plan `planId` on `application` (an id, or a
 * name read from the Hub); fails the test unless there is exactly one.
 * Run names end in characters the Hub generates: specs read them here.
 */
export const planRunNameOf = async (
  page: Page,
  planId: string,
  application: number | string
) => {
  const applicationId =
    typeof application === "number"
      ? application
      : await applicationIdOf(page, application);
  const runs = (await readPlanRuns(page)).filter(
    (run) => run.planId === planId && run.applicationId === applicationId
  );
  expect(
    runs.map((run) => run.name),
    `the run of ${planId} on application ${application}`
  ).toHaveLength(1);
  return runs[0].name;
};

/** The id and the name of every migration plan. */
export const readPlans = async (page: Page) => {
  const workflows = await hubAgenticGet<Workflow[]>(
    page,
    "/workflows?filter=managed:true"
  );
  return workflows.map(({ metadata, spec }) => ({
    id: metadata.name,
    name:
      spec.displayName ||
      metadata.annotations?.["konveyor.io/display-name"] ||
      metadata.name,
  }));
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

/** A SkillCard's display name, as the pages show it. */
export const skillNameOf = async (page: Page, id: string) => {
  const { metadata, spec } = await hubAgenticGet<
    HubResource<{ displayName?: string }>
  >(page, `/skills/${id}`);
  return (
    spec.displayName ||
    metadata.annotations?.["konveyor.io/display-name"] ||
    metadata.name
  );
};

/**
 * Starts a plan run through the Hub route, as the UI does: a workflow run
 * the Hub names from the plan's `generateName`, labelled with its
 * application. Resolves to the run's name.
 */
export const startWorkflowRun = async (
  page: Page,
  {
    planId,
    applicationId,
    targetBranch = "main",
  }: {
    planId: string;
    applicationId: number;
    targetBranch?: string;
  }
) => {
  const created = await hubAgenticRequest<WorkflowRun>(
    page,
    "POST",
    "/workflowruns",
    {
      metadata: {
        generateName: `${planId}-`,
        labels: { [APPLICATION_LABEL]: String(applicationId) },
      },
      spec: {
        workflowRef: planId,
        env: [
          { name: "APP_ID", value: String(applicationId) },
          { name: "TARGET_BRANCH", value: targetBranch },
        ],
      },
    }
  );
  expect(created.status, "POST /hub/agentic/workflowruns").toBe(201);
  return created.body.metadata.name;
};

/**
 * Records the body of every AgentWorkflowRun the page creates (`POST
 * /hub/agentic/workflowruns`), as the UI sends it. Call before the start.
 */
export const recordWorkflowRunCreates = (page: Page) => {
  const bodies: WorkflowRun[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === `${HUB_AGENTIC_API}/workflowruns`
    )
      bodies.push(request.postDataJSON() as WorkflowRun);
  });
  return bodies;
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

/**
 * Opens the page of the one run of plan `planId` on `application` in
 * `world` (`rest` is appended to its path: `/stages/migrate`, `?tab=skills`).
 * Seeded run names do not change when a typed URL reseeds the mock.
 * Resolves to the run's name.
 */
export const gotoPlanRun = async (
  page: Page,
  planId: string,
  application: number | string,
  world: WorldOptions = {},
  rest = ""
) => {
  await bootMockApi(page, world);
  const name = await planRunNameOf(page, planId, application);
  await gotoWorld(page, `/plan-runs/${encodeURIComponent(name)}${rest}`, world);
  return name;
};
