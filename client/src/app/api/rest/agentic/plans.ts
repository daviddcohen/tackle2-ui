import {
  EntityId,
  MigrationPlan,
  MigrationPlanRequest,
  PlanAgentUse,
  WithId,
  assertNotRenamed,
} from "../../../agentic";
import {
  PlanContext,
  toCreateMetadata,
  toMigrationPlan,
  toPlanAgentUse,
  toWorkflowSpec,
} from "../../../agentic/adapters";
import { capabilities } from "../../../agentic/capabilities";
import type { ProposedWorkflow } from "../../agentic/proposed";
import * as hub from "../agent-runs";

import { FieldPaths, hubCall } from "./errors";
import {
  agentNames,
  executionFields,
  readAllWorkflows,
  readMigrationPaths,
  readWorkflowRuns,
  readWorkflows,
  skillNames,
} from "./execution-common";
import { joinedList, readAgents } from "./lists";

// ---------------------------------------------------------------------------
// Plans: AgentWorkflows at `/hub/agentic/workflows`, only the
// Konveyor-managed ones (`?filter=managed:true`). A stage's id is its CRD
// `name`; `requiresApproval` is `execution.mode: approve` (per tool call).
// The display name is the create-time annotation. Joined: in the plans
// list (`runCounts`), `runCount` from the workflow runs (one per batch; a
// single plan's comes from its runs, read apart:
// `useFetchMigrationPlanById`), the stage agents' and excluded skills'
// names, the stage Agent a run fails on (`runBlocker`: no Model, several,
// or a required parameter without a default), and, while
// `targetProfilePlans` is on, the migration paths (`migrationPaths`,
// `applicationImpact`). Readiness is the Ready condition. Proposed: the plan's and stages' `displayName` and the
// `description` (`entityDescriptions`), and the exclusions as every stage's
// `skills.exclude` (`skillExclusions`).
// ---------------------------------------------------------------------------

const PLAN_FIELDS: FieldPaths = {
  "spec.displayName": "name",
  "spec.description": "description",
  "spec.stages": "stages",
};

/** Resources by their `metadata.name`. */
const byName = <T extends { metadata: { name?: string } }>(
  items: readonly T[]
): ReadonlyMap<string, T> =>
  new Map(items.map((item) => [item.metadata.name ?? "", item]));

/** True when a stage of `workflows` excludes a skill. */
const excludesSkills = (workflows: readonly ProposedWorkflow[]) =>
  workflows.some(({ spec }) =>
    spec.stages.some(({ skills }) => (skills?.exclude ?? []).length > 0)
  );

/**
 * What a plan read joins; each join that fails is left out. The skills are
 * read only for the names of the skills a stage excludes, once `workflows`
 * show one: a page that lists plans reads no skills otherwise.
 */
const planContext = async (
  workflows: Promise<readonly ProposedWorkflow[]>,
  { runs: withRuns }: { runs: boolean }
): Promise<PlanContext> => {
  const [runs, migrationPaths, names, agents, skills] = await Promise.all([
    withRuns ? joinedList(readWorkflowRuns) : undefined,
    capabilities.targetProfilePlans
      ? joinedList(readMigrationPaths)
      : undefined,
    agentNames(),
    joinedList(readAgents),
    workflows.then(
      (read) => (excludesSkills(read) ? skillNames() : undefined),
      () => undefined
    ),
  ]);
  return {
    runs,
    migrationPaths,
    agentNames: names,
    agents: agents && byName(agents),
    skillNames: skills,
  };
};

/**
 * The plans. With `runCounts`, each plan's `runCount` from every workflow
 * run: the plans list holds Delete while a plan has runs, and the other
 * pages that list plans need no read of the runs.
 */
export const getMigrationPlans = async ({
  runCounts = false,
}: { runCounts?: boolean } = {}): Promise<MigrationPlan[]> => {
  const workflows = hubCall(readWorkflows);
  const [read, context] = await Promise.all([
    workflows,
    planContext(workflows, { runs: runCounts }),
  ]);
  return read.map((workflow) => toMigrationPlan(workflow, context));
};

/**
 * The Agents every plan on the Hub names, managed or not (the list is read
 * unfiltered): an Agent's Delete check. The Hub deletes an Agent a plan
 * still names, and that plan then stops being Ready.
 */
export const getPlanAgentUses = async (): Promise<PlanAgentUse[]> =>
  (await hubCall(readAllWorkflows)).map(toPlanAgentUse);

export const getMigrationPlanById = async (
  planId: EntityId
): Promise<MigrationPlan> => {
  const read = hubCall(() => hub.getWorkflow(planId));
  const [workflow, context] = await Promise.all([
    read,
    planContext(
      read.then((one) => [one]),
      { runs: false }
    ),
  ]);
  return toMigrationPlan(workflow, context);
};

export const createMigrationPlan = async (
  request: MigrationPlanRequest
): Promise<MigrationPlan> =>
  toMigrationPlan(
    await hubCall(
      () =>
        hub.createWorkflow(
          toCreateMetadata(request.name),
          toWorkflowSpec(request, undefined, executionFields())
        ),
      PLAN_FIELDS
    )
  );

/**
 * Replaces the workflow's spec over its current one (`guide`, `params` and
 * each kept stage's limits stay). Without `entityDescriptions` the name
 * cannot change (`RenameNotSupportedError`, before any write).
 */
export const updateMigrationPlan = async ({
  id: planId,
  ...request
}: WithId<MigrationPlanRequest>) => {
  const proposed = executionFields();
  const current = await hubCall(() => hub.getWorkflow(planId));
  if (!proposed.descriptions) {
    assertNotRenamed(toMigrationPlan(current), request.name);
  }
  await hubCall(
    () =>
      hub.updateWorkflow(
        planId,
        toWorkflowSpec(request, current.spec, proposed)
      ),
    PLAN_FIELDS
  );
};

export const deleteMigrationPlan = (planId: EntityId) =>
  hubCall(() => hub.deleteWorkflow(planId));
