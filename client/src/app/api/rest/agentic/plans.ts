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

import type { Translate } from "./application-migrations";
import { asSaved } from "./as-saved";
import {
  agentNames,
  executionFields,
  readAllWorkflows,
  readMigrationPaths,
  readWorkflowRuns,
  readWorkflows,
  skillNames,
} from "./execution-common";
import { joinedList, readAllAgents } from "./lists";
import { getModels } from "./models";

const byName = <T extends { metadata: { name?: string } }>(
  items: readonly T[]
): ReadonlyMap<string, T> =>
  new Map(items.map((item) => [item.metadata.name ?? "", item]));

const excludesSkills = (workflows: readonly ProposedWorkflow[]) =>
  workflows.some(({ spec }) =>
    spec.stages.some(({ skills }) => (skills?.exclude ?? []).length > 0)
  );

/**
 * A join that fails is left out, so that the plans still show. A stage may name
 * an agent that the Agents list leaves out, so every agent is read. The skills
 * are read only when a stage excludes one, because only an excluded skill needs
 * its name.
 */
const planContext = async (
  workflows: Promise<readonly ProposedWorkflow[]>,
  t: Translate,
  { runs: withRuns }: { runs: boolean }
): Promise<PlanContext> => {
  const [runs, migrationPaths, names, agents, models, skills] =
    await Promise.all([
      withRuns ? joinedList(readWorkflowRuns) : undefined,
      capabilities.targetProfilePlans
        ? joinedList(readMigrationPaths)
        : undefined,
      agentNames(readAllAgents),
      joinedList(readAllAgents),
      joinedList(() => getModels(t)),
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
    models,
    skillNames: skills,
  };
};

/**
 * `runCounts` reads every workflow run, so only the plans list asks for it.
 * `unlisted` adds the plans applied with kubectl or GitOps, to look up a plan
 * that is already named.
 */
export const getMigrationPlans = async (
  t: Translate,
  {
    runCounts = false,
    unlisted = false,
  }: { runCounts?: boolean; unlisted?: boolean } = {}
): Promise<MigrationPlan[]> => {
  const workflows = (unlisted ? readAllWorkflows : readWorkflows)();
  const [read, context] = await Promise.all([
    workflows,
    planContext(workflows, t, { runs: runCounts }),
  ]);
  return read.map((workflow) => toMigrationPlan(workflow, context));
};

/**
 * The Hub deletes an Agent that a plan still names, so this reads every plan,
 * managed or not.
 */
export const getPlanAgentUses = async (): Promise<PlanAgentUse[]> =>
  (await readAllWorkflows()).map(toPlanAgentUse);

export const getMigrationPlanById = async (
  planId: EntityId,
  t: Translate
): Promise<MigrationPlan> => {
  const read = hub.getWorkflow(planId);
  const [workflow, context] = await Promise.all([
    read,
    planContext(
      read.then((one) => [one]),
      t,
      { runs: false }
    ),
  ]);
  return toMigrationPlan(workflow, context);
};

export const createMigrationPlan = async (
  request: MigrationPlanRequest
): Promise<MigrationPlan> =>
  toMigrationPlan(
    await hub.createWorkflow(
      toCreateMetadata(request.name),
      toWorkflowSpec(request, undefined, executionFields())
    )
  );

/**
 * Writes the changed fields over the workflow as the Hub has it now, so that
 * another user's change to the other fields stays.
 */
export const updateMigrationPlan = async ({
  id: planId,
  ...changes
}: WithId<Partial<MigrationPlanRequest>>): Promise<MigrationPlan> => {
  const proposed = executionFields();
  const current = await hub.getWorkflow(planId);
  const request = {
    ...toMigrationPlan(current),
    // The plan's exclusions are those of all its stages together, so writing
    // them back would give every stage all of them.
    excludedSkills: undefined,
    ...changes,
  };
  if (!proposed.entityDescriptions) {
    assertNotRenamed(toMigrationPlan(current), request.name);
  }
  const spec = toWorkflowSpec(request, current.spec, proposed);
  await hub.updateWorkflow(planId, spec);
  return toMigrationPlan(asSaved(current, spec));
};

export const deleteMigrationPlan = (planId: EntityId) =>
  hub.deleteWorkflow(planId);
