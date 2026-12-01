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
import type {
  approveStageRun,
  assignPlanToTargetProfile,
  resolveApplicationMigrationRequest,
  updateApplicationSkills,
  updateArchetypeSkills,
  updateSkillCollectionAgents,
  updateSkillCollectionMemberships,
  updateTargetProfileSkills,
} from "@app/api/rest/agentic";

/** One operation: the payload the app passes to the API, and the answer. */
export interface Write<Payload, Response = void> {
  payload: Payload;
  response: Response;
}

type Payload<F extends (...args: never[]) => unknown> = Parameters<F>[0];

/**
 * Each write group's operations. Operations marked "Hub: several requests"
 * are several requests on the Hub, rebuilt into one payload by the stubs:
 * see "Transport changes" in `index.ts`.
 */
export interface AgenticWrites {
  skills: {
    create: Write<SkillRequest, Skill>;
    update: Write<WithId<SkillRequest>>;
    delete: Write<EntityId>;
    /** Hub: several requests (one PUT per changed SkillCollection). */
    setCollections: Write<Payload<typeof updateSkillCollectionMemberships>>;
  };
  skillCollections: {
    create: Write<SkillCollectionRequest, SkillCollection>;
    update: Write<WithId<SkillCollectionRequest>>;
    delete: Write<EntityId>;
    /** Hub: several requests (one PUT per changed Agent). */
    setAgents: Write<Payload<typeof updateSkillCollectionAgents>>;
  };
  /** Skills attached to an archetype, a target profile or an application. */
  skillAssociations: {
    archetype: Write<Payload<typeof updateArchetypeSkills>>;
    targetProfile: Write<Payload<typeof updateTargetProfileSkills>>;
    application: Write<Payload<typeof updateApplicationSkills>>;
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
  };
  planRuns: {
    /**
     * Hub: several requests (a decision on each workflow run of the batch
     * whose stage awaits one). The Hub answers no content.
     */
    approve: Write<Payload<typeof approveStageRun>>;
    /**
     * One entry per workflow run deleted (a plan run delete sends one
     * DELETE per workflow run of the batch): its name. The Hub answers no
     * content.
     */
    delete: Write<string>;
  };
  applicationMigrations: {
    /**
     * One entry per workflow run the start creates (one per application,
     * in request order): what it was started with. A reply gives the
     * created run the name the Hub gives its plan run.
     */
    start: Write<WorkflowRunStart, { displayName?: string } | void>;
    /** A decision on the stage the application's latest run awaits. */
    decide: Write<Payload<typeof resolveApplicationMigrationRequest>>;
  };
}

export type AgenticWriteGroup = keyof AgenticWrites;

export type PayloadOf<W> = W extends Write<infer P, unknown> ? P : never;
export type ResponseOf<W> = W extends Write<unknown, infer R> ? R : never;
