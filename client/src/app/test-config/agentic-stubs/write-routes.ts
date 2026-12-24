/**
 * The domain payload each write operation logs and the reply it takes:
 * what the app passed to the REST function, decoded back from the Hub
 * requests (`config-writes.ts`, `execution-writes.ts`).
 */
import type {
  Agent,
  AgentRequest,
  AgentTestRun,
  AgentTestRunRequest,
  EntityId,
  MigrationPlan,
  MigrationPlanRequest,
  ModelProjection,
  ModelRequest,
  Provider,
  ProviderRequest,
  Skill,
  SkillCollection,
  SkillCollectionRequest,
  SkillRequest,
  WithId,
} from "@app/agentic";
import type { WorkflowRunStart } from "@app/agentic/adapters";
import type { SkillAttachmentsPatch } from "@app/api/agentic/proposed";
import type {
  PlanRunDecision,
  assignPlanToTargetProfile,
  unassignPlanFromTargetProfile,
  updateApplicationSkills,
  updateArchetypeSkills,
  updateTargetProfileSkills,
} from "@app/api/rest/agentic";

/** One operation: the payload the app passes to the API, and the answer. */
export interface Write<Payload, Response = void> {
  payload: Payload;
  response: Response;
}

type Payload<F extends (...args: never[]) => unknown> = Parameters<F>[0];

/**
 * Each write group's operations. Some are several requests on the Hub,
 * rebuilt into one payload by the stubs: see `index.ts`.
 */
export interface AgenticWrites {
  skills: {
    create: Write<SkillRequest, Skill>;
    update: Write<WithId<SkillRequest>>;
    delete: Write<EntityId>;
  };
  skillCollections: {
    create: Write<SkillCollectionRequest, SkillCollection>;
    update: Write<WithId<SkillCollectionRequest>>;
    delete: Write<EntityId>;
  };
  /** Skills attached to an archetype, a target profile or an application. */
  skillAssociations: {
    archetype: Write<Payload<typeof updateArchetypeSkills>>;
    targetProfile: Write<Payload<typeof updateTargetProfileSkills>>;
    application: Write<Payload<typeof updateApplicationSkills>>;
    /** One skill's attachments changed from the skill: only the changes. */
    skill: Write<{ skillId: EntityId } & SkillAttachmentsPatch>;
  };
  models: {
    create: Write<ModelRequest, ModelProjection>;
    update: Write<WithId<ModelRequest>>;
    delete: Write<EntityId>;
    setDefault: Write<EntityId, ModelProjection>;
  };
  providers: {
    create: Write<ProviderRequest, Provider>;
    update: Write<WithId<ProviderRequest>>;
    delete: Write<EntityId>;
  };
  agents: {
    create: Write<AgentRequest, Agent>;
    update: Write<WithId<AgentRequest>>;
    delete: Write<EntityId>;
  };
  agentTestRuns: { start: Write<AgentTestRunRequest, AgentTestRun> };
  plans: {
    create: Write<MigrationPlanRequest, MigrationPlan>;
    update: Write<WithId<MigrationPlanRequest>>;
    delete: Write<EntityId>;
    /** The plan a target profile uses. */
    assign: Write<Payload<typeof assignPlanToTargetProfile>>;
    /** The target profile that no longer uses the plan, unless it moved. */
    unassign: Write<Payload<typeof unassignPlanFromTargetProfile>>;
  };
  planRuns: {
    /**
     * One entry per run decided (`decidePlanRuns` sends a decision on the
     * awaiting stage of each listed run): the run's name, the stage and the
     * decision.
     */
    decide: Write<{
      name: string;
      stageId: string;
      decision: PlanRunDecision;
    }>;
    /** One entry per run deleted: its name. The Hub answers no content. */
    delete: Write<string>;
    /** One entry per run canceled (proposed `workflowRunCancel`): its name. */
    cancel: Write<string>;
  };
  applicationMigrations: {
    /**
     * One entry per run the start creates (one per application, in
     * request order): what it was started with. A reply names the created
     * run; without one it is named from its `generateName` as the Hub
     * names it.
     */
    start: Write<WorkflowRunStart, { name?: string } | void>;
  };
}

export type AgenticWriteGroup = keyof AgenticWrites;

export type PayloadOf<W> = W extends Write<infer P, unknown> ? P : never;
export type ResponseOf<W> = W extends Write<unknown, infer R> ? R : never;
