/**
 * Migration Plan (domain) <-> AgentWorkflow (konveyor.io/v1alpha1,
 * `/hub/agentic/workflows`).
 */
import type * as Crd from "@app/api/agentic/contract";
import { READY_CONDITION } from "@app/api/agentic/contract";
import type {
  MigrationPathResource,
  ProposedWorkflow,
  ProposedWorkflowRun,
  ProposedWorkflowSpec,
  ProposedWorkflowStage,
} from "@app/api/agentic/proposed";

import {
  EntityRef,
  HubRef,
  MigrationPath,
  MigrationPlan,
  MigrationPlanRequest,
  PlanReadiness,
  PlanRunBlocker,
  PlanStage,
} from "../types";

import {
  NameIndex,
  ProposedFields,
  isOperatorManaged,
  toDescribedSpec,
  toDisplayName,
  toEntityId,
  toEntityRef,
  toResourceName,
  toUpdateTime,
} from "./common";
import { toPlanRunId } from "./plan-runs";

/**
 * Which proposed execution fields a write may carry, on top of the
 * configuration plane's (`ProposedFields`): each only while its capability
 * is on, as the Hub decodes strictly.
 */
export interface ExecutionFields extends ProposedFields {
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
  /** The Agents by name, for the stage Agent without a Model (`runBlocker`). */
  agents?: ReadonlyMap<string, Crd.AgentResource>;
  /** SkillCard display names, for `excludedSkills`. */
  skillNames?: NameIndex;
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name);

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

/** The workflow's Ready condition; undefined until the controller set it. */
export const toPlanReadiness = (
  workflow: Pick<Crd.AgentWorkflow, "status">
): PlanReadiness | undefined => {
  const ready = workflow.status?.conditions?.find(
    ({ type }) => type === READY_CONDITION
  );
  if (ready == null) return undefined;
  const message = ready.message?.trim();
  return ready.status === "True"
    ? { ready: true }
    : { ready: false, ...(message ? { message } : {}) };
};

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
    .sort(
      (a, b) =>
        byName(a.archetype, b.archetype) ||
        byName(a.targetProfile, b.targetProfile)
    );

/** The applications those paths can migrate, each once, in name order. */
const toApplicationImpact = (paths: MigrationPathResource[]) => {
  const applications = new Map<number, HubRef>();
  paths.forEach((path) =>
    path.applications.forEach((application) =>
      applications.set(application.id, hubRef(application))
    )
  );
  const sorted = [...applications.values()].sort(byName);
  return { matching: sorted.length, applications: sorted };
};

/** The plan runs of workflow `id`: its runs counted once per batch. */
const toRunCount = (id: string, runs: readonly ProposedWorkflowRun[]) =>
  new Set(runs.filter((run) => run.spec.workflowRef === id).map(toPlanRunId))
    .size;

/**
 * The first stage Agent of `workflow` that declares no Gateway: a run that
 * sets no Model of its own fails on that stage. A stage whose Agent is
 * not in `agents` (by name) is not checked.
 */
export const toPlanRunBlocker = (
  workflow: Crd.AgentWorkflow | ProposedWorkflow,
  agents: ReadonlyMap<string, Crd.AgentResource>
): PlanRunBlocker | undefined => {
  for (const { agentRef } of workflow.spec.stages ?? []) {
    const agent = agents.get(agentRef);
    if (agent != null && (agent.spec.gateways ?? []).length === 0) {
      return {
        kind: "noModel",
        agent: {
          id: toEntityId(agent.metadata),
          name: toDisplayName(agent.metadata, agent.spec),
        },
      };
    }
  }
  return undefined;
};

/**
 * AgentWorkflow -> Migration Plan. A stage's id is the CRD stage `name`, its
 * name the proposed `displayName` (`entityDescriptions`) or else that name;
 * `requiresApproval` is `execution.mode === "approve"`, which gates every
 * tool call of the stage, not the stage as a whole. The plan's name is
 * `toDisplayName`, its description the proposed `spec.description` ("" when
 * absent; `spec.guide` is guidance for the agents). Joined from `context`
 * when given, absent otherwise: `migrationPaths` and `applicationImpact`
 * (the migration paths), `runCount` (the runs) and the display names of
 * stage agents and excluded skills. `excludedSkills` is the union of the
 * stages' proposed `skills.exclude`; `readiness` the Ready condition;
 * `runBlocker` the first stage Agent without a Model (from the Agents).
 */
export const toMigrationPlan = (
  workflow: Crd.AgentWorkflow | ProposedWorkflow,
  { runs, migrationPaths, agentNames, agents, skillNames }: PlanContext = {}
): MigrationPlan => {
  const id = toEntityId(workflow.metadata);
  const spec: ProposedWorkflowSpec = workflow.spec;
  const stages = spec.stages ?? [];
  const paths = migrationPaths != null ? pathsOf(id, migrationPaths) : [];
  const excludedSkills = toExcludedSkills(stages, skillNames);
  const readiness = toPlanReadiness(workflow);
  const runBlocker =
    agents != null ? toPlanRunBlocker(workflow, agents) : undefined;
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
 * MigrationPlanRequest -> AgentWorkflow spec, spread over `base`. An existing
 * stage keeps its id as the CRD stage name; a new stage gets a name derived
 * from its display name (unique within the workflow; the CRD pattern is
 * `^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$`, at most 63 characters). On update pass
 * the current `workflow.spec` as `base`: the Hub replaces the whole spec, so
 * `guide`, `params`, each kept stage's own fields (execution limits,
 * `askUser`) and any field this contract does not know yet come from it.
 * The proposed fields go only where `proposed` allows: the plan's and each
 * stage's `displayName` and the `description` (`descriptions`), and the
 * plan's exclusions as every stage's `skills.exclude` (`exclusions`). Off,
 * a display name lives only in the create-time annotation, and the stage
 * display name only in the stage name derived from it.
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
      const {
        displayName: _displayName,
        skills: _skills,
        ...current
      } = baseStages.get(name) ?? ({} as Partial<ProposedWorkflowStage>);
      const { mode, ...limits } = current.execution ?? {};
      const execution: Crd.ExecutionSpec = {
        ...limits,
        mode: toStageMode(stage.requiresApproval, mode),
      };
      const hasExecution = Object.values(execution).some((v) => v != null);
      return {
        ...current,
        name,
        ...(proposed.descriptions ? { displayName: stage.name.trim() } : {}),
        agentRef: stage.agent.id,
        instructions: stage.instructions || undefined,
        execution: hasExecution ? execution : undefined,
        ...(proposed.exclusions && exclude.length > 0
          ? { skills: { exclude } }
          : {}),
      };
    }),
  };
};
