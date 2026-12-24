/**
 * Migration Plan (domain) <-> AgentWorkflow (konveyor.io/v1alpha1,
 * `/hub/agentic/workflows`).
 */
import type * as Crd from "@app/api/agentic/contract";
import { MANAGED_LABEL } from "@app/api/agentic/contract";
import type {
  MigrationPathResource,
  ProposedWorkflow,
  ProposedWorkflowRun,
  ProposedWorkflowSpec,
  ProposedWorkflowStage,
} from "@app/api/agentic/proposed";

import { compareMigrationPaths, getRunModels } from "../projection";
import {
  Agent,
  AgentParameter,
  EntityRef,
  HubRef,
  MigrationPath,
  MigrationPlan,
  MigrationPlanRequest,
  ModelProjection,
  PlanAgentUse,
  PlanReadiness,
  PlanRunBlocker,
  PlanStage,
} from "../types";

import { toAgent } from "./agents";
import {
  NameIndex,
  isOperatorManaged,
  toDescribedSpec,
  toDisplayName,
  toEntityId,
  toEntityRef,
  toReadiness,
  toResourceName,
  toUpdateTime,
} from "./common";

/**
 * Which proposed fields a write of a plan or a run may carry: each only while
 * its capability is on, as the Hub decodes strictly.
 */
export interface ExecutionFields {
  /** `displayName` and `description` of a plan and its stages. */
  entityDescriptions?: boolean;
  /** Stage and run `skills.exclude` (`skillExclusions`). */
  exclusions?: boolean;
  /** A run's `targetProfile` and `archetype` (`targetProfilePlans`). */
  targetProfiles?: boolean;
}

/** What a plan read joins: each absent when not read (or not readable). */
export interface PlanContext {
  /** Every AgentWorkflowRun, for `runCount`. */
  runs?: readonly ProposedWorkflowRun[];
  /** The Hub's migration paths (`targetProfilePlans`). */
  migrationPaths?: readonly MigrationPathResource[];
  /** Agent display names, for the stage agents. */
  agentNames?: NameIndex;
  /** The Agents by name, for `runBlocker` and `runModels`. */
  agents?: ReadonlyMap<string, Crd.AgentResource>;
  models?: ModelProjection[];
  /** SkillCard display names, for `excludedSkills`. */
  skillNames?: NameIndex;
}

/** Name order, numbers by value ("Java 8" before "Java 11"). */
const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { numeric: true });

const hubRef = ({ id, name }: { id: number; name: string }): HubRef => ({
  id,
  name,
});

const toStage = (
  stage: ProposedWorkflowStage,
  index: number,
  agentNames?: NameIndex
): PlanStage => ({
  id: stage.name,
  name: stage.displayName?.trim() || stage.name,
  agent: toEntityRef(stage.agentRef, agentNames),
  instructions: stage.instructions ?? "",
  requiresApproval: stage.execution?.mode === "approve",
  order: index + 1,
});

/**
 * The SkillCards a workflow excludes: the union of its stages' proposed
 * `skills.exclude`, in first-seen order. Undefined when none.
 */
const toExcludedSkills = (
  stages: readonly ProposedWorkflowStage[],
  skillNames?: NameIndex
): EntityRef[] | undefined => {
  const refs = [
    ...new Set(
      stages.flatMap(({ skills }) => (skills?.exclude ?? []).map((s) => s.ref))
    ),
  ];
  return refs.length > 0
    ? refs.map((ref) => toEntityRef(ref, skillNames))
    : undefined;
};

/** The workflow's Ready condition (`toReadiness`). */
export const toPlanReadiness = (
  workflow: Pick<Crd.AgentWorkflow, "metadata" | "status">
): PlanReadiness | undefined => toReadiness(workflow);

/** The migration paths whose target profile uses the workflow `id`. */
const pathsOf = (
  id: string,
  paths: readonly MigrationPathResource[]
): MigrationPathResource[] => paths.filter(({ workflow }) => workflow === id);

const toMigrationPaths = (paths: MigrationPathResource[]): MigrationPath[] =>
  paths
    .map((path) => ({
      archetype: hubRef(path.archetype),
      targetProfile: hubRef(path.targetProfile),
    }))
    .sort(compareMigrationPaths);

/** The applications those paths can migrate, each once, in name order. */
const toApplicationImpact = (paths: MigrationPathResource[]) => {
  const applications = new Map<number, HubRef>();
  paths.forEach((path) =>
    // Null for an archetype without applications.
    path.applications?.forEach((application) =>
      applications.set(application.id, hubRef(application))
    )
  );
  const sorted = [...applications.values()].sort(byName);
  return { matching: sorted.length, applications: sorted };
};

/** The plan runs of workflow `id`: its workflow runs. */
const toRunCount = (id: string, runs: readonly ProposedWorkflowRun[]) =>
  runs.filter((run) => run.spec.workflowRef === id).length;

/** The first required parameter without a default: a plan run sets none. */
const missingParameter = (
  parameters: AgentParameter[]
): AgentParameter | undefined =>
  parameters.find(
    ({ required, defaultValue }) =>
      required === true && (defaultValue ?? "") === ""
  );

type AgentsByName = ReadonlyMap<string, Crd.AgentResource>;

/** An Agent that is not in `agents` is left out, so nothing is said of it. */
const stageAgentsOf = (
  workflow: Crd.AgentWorkflow | ProposedWorkflow,
  agents: AgentsByName = new Map()
): Agent[] =>
  (workflow.spec.stages ?? []).flatMap(({ agentRef }) => {
    const agent = agents.get(agentRef);
    return agent != null ? [toAgent(agent)] : [];
  });

/** `getRunModels` of the stage Agents: one Model serves every stage. */
export const toPlanRunModels = (
  workflow: Crd.AgentWorkflow | ProposedWorkflow,
  agents?: AgentsByName,
  models: ModelProjection[] = []
) => getRunModels(stageAgentsOf(workflow, agents), models);

/**
 * Why a run of the workflow would fail or wait. `models` is undefined when
 * they could not be read.
 */
export const toPlanRunBlocker = (
  workflow: Crd.AgentWorkflow | ProposedWorkflow,
  agents?: AgentsByName,
  models?: ModelProjection[]
): PlanRunBlocker | undefined => {
  for (const { id, name, parameters } of stageAgentsOf(workflow, agents)) {
    const missing = missingParameter(parameters);
    if (missing != null) {
      return {
        kind: "missingParameter",
        agent: { id, name },
        parameter: missing.name,
      };
    }
  }
  if (toPlanRunModels(workflow, agents, models)?.length === 0) {
    return { kind: models != null ? "noModel" : "modelsUnread" };
  }
  const readiness = toPlanReadiness(workflow);
  return readiness?.ready === false
    ? {
        kind: "notReady",
        ...(readiness.message != null ? { message: readiness.message } : {}),
      }
    : undefined;
};

/** The Agents a workflow's stages name. */
export const toPlanAgentUse = (
  workflow: Crd.AgentWorkflow | ProposedWorkflow
): PlanAgentUse => ({
  id: toEntityId(workflow.metadata),
  name: toDisplayName(workflow.metadata, workflow.spec),
  agentIds: [
    ...new Set((workflow.spec.stages ?? []).map(({ agentRef }) => agentRef)),
  ],
  isListed: workflow.metadata.labels?.[MANAGED_LABEL] === "true",
});

/**
 * What comes from the runs or the migration paths stays undefined when
 * `context` does not hold them, which is not the same as none.
 * `execution.mode: approve` gates every tool call of the stage, not the stage
 * as a whole.
 */
export const toMigrationPlan = (
  workflow: Crd.AgentWorkflow | ProposedWorkflow,
  {
    runs,
    migrationPaths,
    agentNames,
    agents,
    models,
    skillNames,
  }: PlanContext = {}
): MigrationPlan => {
  const id = toEntityId(workflow.metadata);
  const spec: ProposedWorkflowSpec = workflow.spec;
  const stages = spec.stages ?? [];
  const paths = migrationPaths != null ? pathsOf(id, migrationPaths) : [];
  const excludedSkills = toExcludedSkills(stages, skillNames);
  const readiness = toPlanReadiness(workflow);
  const runBlocker = toPlanRunBlocker(workflow, agents, models);
  const runModels = toPlanRunModels(workflow, agents, models);
  return {
    id,
    name: toDisplayName(workflow.metadata, spec),
    description: spec.description ?? "",
    stages: stages.map((stage, index) => toStage(stage, index, agentNames)),
    migrationPaths:
      migrationPaths != null ? toMigrationPaths(paths) : undefined,
    ...(excludedSkills != null ? { excludedSkills } : {}),
    applicationImpact:
      migrationPaths != null ? toApplicationImpact(paths) : undefined,
    runCount: runs != null ? toRunCount(id, runs) : undefined,
    ...(readiness != null ? { readiness } : {}),
    ...(runBlocker != null ? { runBlocker } : {}),
    ...(runModels != null ? { runModels } : {}),
    operatorManaged: isOperatorManaged(workflow),
    createTime: workflow.metadata.creationTimestamp,
    updateTime: toUpdateTime(workflow.metadata),
  };
};

/**
 * Approval on: `approve`. Approval off: the existing mode unless it was
 * `approve`, so the stage falls back to the default (`auto`).
 */
const toStageMode = (
  requiresApproval: boolean,
  current: Crd.ExecutionMode | undefined
): Crd.ExecutionMode | undefined => {
  if (requiresApproval) return "approve";
  return current === "approve" ? undefined : current;
};

const uniqueName = (text: string, taken: Set<string>) => {
  const base = toResourceName(text, 60) || "stage";
  let name = base;
  for (let suffix = 2; taken.has(name); suffix++) name = `${base}-${suffix}`;
  taken.add(name);
  return name;
};

/**
 * The Hub replaces the whole spec on an update, so `base` is the spec as the
 * Hub has it now: what the request does not hold stays as it is there. Without
 * `excludedSkills` in the request, each kept stage keeps its own exclusions.
 */
export const toWorkflowSpec = (
  request: MigrationPlanRequest,
  base?: ProposedWorkflowSpec,
  proposed: ExecutionFields = {}
): ProposedWorkflowSpec => {
  const baseStages = new Map(
    (base?.stages ?? []).map((stage) => [stage.name, stage])
  );
  const taken = new Set(
    request.stages.flatMap(({ id }) => (id != null ? [id] : []))
  );
  const exclude = (request.excludedSkills ?? []).map(({ id }) => ({
    ref: id,
  }));
  return {
    ...base,
    ...toDescribedSpec(request, proposed),
    stages: request.stages.map((stage): ProposedWorkflowStage => {
      const name = stage.id ?? uniqueName(stage.name, taken);
      // A new stage can get the name of a stage removed in the same edit:
      // only a kept one (with an id) has fields to keep.
      const current = stage.id != null ? baseStages.get(stage.id) : undefined;
      const { mode, ...limits } = current?.execution ?? {};
      const execution: Crd.ExecutionSpec = {
        ...limits,
        mode: toStageMode(stage.requiresApproval, mode),
      };
      const hasExecution = Object.values(execution).some((v) => v != null);
      return {
        ...current,
        name,
        ...(proposed.entityDescriptions
          ? { displayName: stage.name.trim() }
          : {}),
        agentRef: stage.agent.id,
        instructions: stage.instructions || undefined,
        execution: hasExecution ? execution : undefined,
        ...(proposed.exclusions && request.excludedSkills != null
          ? { skills: exclude.length > 0 ? { exclude } : undefined }
          : {}),
      };
    }),
  };
};
