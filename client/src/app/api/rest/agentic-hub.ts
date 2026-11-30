/**
 * Reference only: NOT imported by app code. The starting point for wiring the
 * agentic UI to the real Hub (docs/agentic-handoff.md, wiring checklist).
 *
 * Each function has the same name and signature as its counterpart in
 * `./agentic.ts` (the prototype REST module the hooks call; a type test in
 * `agentic-hub.test.ts` enforces it), but calls the Hub's CRD API
 * (`./agent-runs.ts`, `/hub/agentic/*`) and maps through the adapters in
 * `@app/agentic/adapters`. To wire a group, move its functions into
 * `./agentic.ts` (or re-export them from there); hooks and pages do not change.
 *
 * Covered: the execution-plane groups the Hub serves (Agent test runs,
 * Plans, Plan runs, and starting migrations with one selected Plan). The
 * configuration plane (Skills, Skill collections, Models, Providers and
 * Agents) is wired: `./agentic/{skills,skill-collections,models,providers,
 * agents}.ts` call the Hub and the proposed paths themselves.
 *
 * Not covered, because the backend has no contract or the UI does not collect
 * what the CRD requires (hand-off doc, "Design questions blocking backend
 * integration" and section 7):
 * - `approveStageRun`, `resolveApplicationMigrationRequest` (ACP permission
 *   answers inside a live session);
 * - `assignPlanToTargetProfile`, `getApplicationMigrations`, "recommended
 *   Plan" starts, `resolvePlanSkills` (no resolve endpoint, so no per-stage
 *   `SkillsByStage`; Plan `excludedSkills` has no CRD field and is dropped
 *   on save);
 * - run skills snapshots (`PlanRun.skills`) and the application view's
 *   `skills`: the controller records no per-stage skills yet
 *   (agentic-controller#172);
 * - run skill review (`ApplicationMigrationView.migrationPaths`, a run's
 *   target profile picks and own exclusions on the start request,
 *   `PlanRun.excludedSkills`, `PlanRun.targetProfiles`): no CRD field;
 *   starts write neither the picks nor the exclusions on the run
 *   (`toWorkflowRunInputs`).
 *
 * Known limits, to settle when wiring:
 * - Run applications are named `#<id>`: pass an `ApplicationNameIndex` built
 *   from `useFetchApplications` (join in the hook, not here, so polling does
 *   not refetch every application).
 * - Lists are whole-namespace and unfiltered (the Hub has no selectors), so a
 *   polled list refetches everything it joins.
 * - Writes are read-modify-write: the Hub replaces the whole spec on PUT and
 *   has no optimistic concurrency, so the last write wins.
 * - Hub errors other than NotFound (AlreadyExists, CRD validation, RBAC)
 *   arrive as 500 with the Kubernetes message.
 */
import type * as Crd from "@app/api/agentic/contract";

import {
  AgentTestRunRequest,
  EntityId,
  MigrationPlanRequest,
  StartApplicationMigrationsRequest,
  WithId,
  assertNotRenamed,
} from "../../agentic";
import {
  isAgentTestRun,
  toAgentTestRun,
  toCreateRunInput,
  toMigrationPlan,
  toNewResourceName,
  toPlanRun,
  toStartResponse,
  toWorkflowRunInputs,
  toWorkflowSpec,
} from "../../agentic/adapters";

import * as hub from "./agent-runs";

// ---------------------------------------------------------------------------
// Agent test runs
// ---------------------------------------------------------------------------

export const getAgentTestRuns = async (agentId?: EntityId) =>
  (await hub.getAgentRuns())
    .filter(isAgentTestRun)
    .filter((run) => agentId == null || run.spec.agentRef === agentId)
    .map((run) => toAgentTestRun(run));

/**
 * An AgentRun stages only its Agent's skills (controller
 * `resolveSkillVolumes`), so a run with added skills is refused rather than
 * started without them.
 */
export const startAgentTestRun = async (request: AgentTestRunRequest) => {
  if ((request.addedSkills ?? []).length > 0) {
    throw new Error("Skills added to a test run have no Hub backend.");
  }
  return toAgentTestRun(await hub.createAgentRun(toCreateRunInput(request)));
};

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

export const getMigrationPlans = async () => {
  const [workflows, runs] = await Promise.all([
    hub.getWorkflows(),
    hub.getWorkflowRuns(),
  ]);
  return workflows.map((workflow) => toMigrationPlan(workflow, runs));
};

export const getMigrationPlanById = async (planId: EntityId) => {
  const [workflow, runs] = await Promise.all([
    hub.getWorkflow(planId),
    hub.getWorkflowRuns(),
  ]);
  return toMigrationPlan(workflow, runs);
};

/**
 * `description` and `excludedSkills` have no backend and are not stored.
 */
export const createMigrationPlan = async (request: MigrationPlanRequest) =>
  toMigrationPlan(
    await hub.createWorkflow(
      toNewResourceName(request.name),
      toWorkflowSpec(request)
    )
  );

export const updateMigrationPlan = async ({
  id: planId,
  ...request
}: WithId<MigrationPlanRequest>) => {
  const current = await hub.getWorkflow(planId);
  assertNotRenamed(toMigrationPlan(current), request.name);
  await hub.updateWorkflow(planId, toWorkflowSpec(request, current.spec));
  return undefined;
};

export const deleteMigrationPlan = (planId: EntityId) =>
  hub.deleteWorkflow(planId).then(() => undefined);

// ---------------------------------------------------------------------------
// Plan runs
// ---------------------------------------------------------------------------

export const getPlanRuns = async (planId?: EntityId) => {
  const [runs, agentRuns] = await Promise.all([
    hub.getWorkflowRuns(),
    hub.getAgentRuns(),
  ]);
  return runs
    .filter((run) => planId == null || run.spec.workflowRef === planId)
    .map((run) => toPlanRun(run, { agentRuns }));
};

export const getPlanRunById = async (runId: EntityId) => {
  const run = await hub.getWorkflowRun(runId);
  const agentRuns = await Promise.all(
    (run.status?.stages ?? []).flatMap(({ agentRunName }) =>
      agentRunName != null ? [hub.getAgentRun(agentRunName)] : []
    )
  );
  return toPlanRun(run, { agentRuns });
};

// ---------------------------------------------------------------------------
// Starting migrations
// ---------------------------------------------------------------------------

/**
 * One AgentWorkflowRun per application, created one after the other. Only
 * `planSelection: "single"` works ("recommended" needs the Hub's Plan
 * resolution). A failure stops at that application and rejects; the runs
 * already created keep running (decide the partial-failure behavior when
 * wiring).
 */
export const startApplicationMigrations = async (
  request: StartApplicationMigrationsRequest
) => {
  const created: Crd.AgentWorkflowRun[] = [];
  for (const input of toWorkflowRunInputs(request)) {
    created.push(await hub.createWorkflowRun(input));
  }
  return toStartResponse(created);
};
