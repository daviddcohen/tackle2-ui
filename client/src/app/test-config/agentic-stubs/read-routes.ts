/**
 * The domain data each read group serves and what each request asks: the
 * fixture types of `stubAgentic`. Where each goes on the wire is in
 * `config-reads.ts` and `execution-reads.ts`.
 */
import type {
  Agent,
  AgentTestRun,
  ApplicationMigrationMap,
  AvailableModel,
  EntityId,
  MigrationPlan,
  ModelProjection,
  PlanRun,
  Provider,
  ResolvePlanSkillsRequest,
  ResolvePlanSkillsResponse,
  Skill,
  SkillCollection,
  SkillPlansResponse,
  StageAgentRun,
} from "@app/agentic";
import type { AgentRun } from "@app/api/agentic/contract";

import type { CollectionRead, LogFixture, TranscriptFixture } from "./fixtures";

/**
 * A list the Hub serves whole and the client filters: the fixture is asked
 * for all of it.
 */
type WholeList = Record<string, never>;

/** The domain data each read group serves, and what each request asks. */
export interface AgenticReads {
  /** Skills: the list and each Skill by id. */
  skills: { data: Skill[]; request: CollectionRead };
  /** The plans that resolve a Skill. */
  skillPlans: { data: SkillPlansResponse; request: { skillId: EntityId } };
  skillCollections: { data: SkillCollection[]; request: CollectionRead };
  models: { data: ModelProjection[]; request: CollectionRead };
  providers: { data: Provider[]; request: CollectionRead };
  /** The models a provider offers. */
  availableModels: {
    data: AvailableModel[];
    request: { providerId: EntityId };
  };
  agents: { data: Agent[]; request: CollectionRead };
  /** Agent test runs (the client keeps the agent's own). */
  agentTestRuns: { data: AgentTestRun[]; request: WholeList };
  plans: { data: MigrationPlan[]; request: CollectionRead };
  /** The skill resolution of a plan draft. */
  planSkillsResolve: {
    data: ResolvePlanSkillsResponse;
    request: ResolvePlanSkillsRequest;
  };
  /** Plan runs (the client keeps the plan's or the application's own). */
  planRuns: { data: PlanRun[]; request: WholeList };
  /**
   * The agent runs of plan runs. On the Hub the client composes them from
   * the plan run's workflow runs and one AgentRun read per stage: see
   * `index.ts`. The fixture is asked for every run's (`runId` absent) where
   * the workflow runs are listed.
   */
  stageAgentRuns: { data: StageAgentRun[]; request: { runId?: EntityId } };
  /** The AgentRun resource of an agent run. */
  agentRunResources: { data: AgentRun; request: { name: string } };
  agentRunTranscripts: {
    data: TranscriptFixture;
    request: { name: string; offset: number };
  };
  /** By container; a container without a log answers 404. */
  agentRunLogs: {
    data: Record<string, LogFixture>;
    request: { name: string; container: string; offset: number; line?: number };
  };
  /**
   * By application id, filtered by the applications asked for (undefined:
   * every application, as the inventory asks).
   */
  applicationMigrations: {
    data: ApplicationMigrationMap;
    request: { applicationIds?: number[] };
  };
}

export type AgenticReadGroup = keyof AgenticReads;
