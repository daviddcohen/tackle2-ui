import type { AgentRunPhase } from "@app/api/agentic/contract";
import { Ref } from "@app/api/models";

import type { PROVIDER_TYPES } from "./adapters/models";

/** An agentic resource's Kubernetes `metadata.name`, never its display name. */
export type EntityId = string;

export interface EntityRef {
  id: EntityId;
  name: string;
}

/** The server owns the name, so a client cannot write a stale one. */
export interface IdRef<T extends EntityId | number = EntityId> {
  id: T;
}

export type HubRef = Ref;

/** `notVerified` is usable: the controller cannot check its provider. */
export type VerificationStatus =
  "verified" | "notVerified" | "unreachable" | "pending";

export type WithId<T> = T & { id: EntityId };

/** Only the user's changes, so what someone else saved meanwhile stays. */
export interface IdRefChanges {
  add: IdRef[];
  remove: IdRef[];
}

export type SkillSourceType = "inline" | "git" | "oci";

/** `rule` is part of every prompt; `skill` is opened when it is relevant. */
export type SkillLoadPolicy = "rule" | "skill";

export type SkillAssociationScope =
  "agent" | "archetype" | "targetProfile" | "application";

export type HubSkillAssociationScope = Exclude<SkillAssociationScope, "agent">;

export type SkillAssociation =
  | { scope: "agent"; resource: EntityRef }
  | { scope: HubSkillAssociationScope; resource: HubRef };

export type HubSkillAssociation = Extract<
  SkillAssociation,
  { scope: HubSkillAssociationScope }
>;

export interface Skill {
  id: EntityId;
  name: string;
  description: string;
  sourceType: SkillSourceType;
  content?: string;
  repoUrl?: string;
  repoBranch?: string;
  repoPath?: string;
  imageRef?: string;
  loadPolicy?: SkillLoadPolicy;
  associations?: SkillAssociation[];
  /** Absent until the controller reports on the current spec. */
  readiness?: Readiness;
  /** Installed by the operator, which reverts any edit: read-only. */
  operatorManaged?: boolean;
  /**
   * The controller made it from this collection's image and rewrites it:
   * read-only.
   */
  generatedBy?: EntityId;
  createTime?: string;
  updateTime?: string;
}

export interface SkillRequest {
  name: string;
  description: string;
  sourceType: SkillSourceType;
  content?: string;
  repoUrl?: string;
  repoBranch?: string;
  repoPath?: string;
  imageRef?: string;
  loadPolicy?: SkillLoadPolicy;
}

export interface SkillCollectionSourceEntry {
  name: string;
  sourceType: Exclude<SkillSourceType, "inline">;
  location: string;
}

export interface SkillCollection {
  id: EntityId;
  name: string;
  description: string;
  skills: EntityRef[];
  sourceEntries?: SkillCollectionSourceEntry[];
  /**
   * Members from the collection's image or source: they cannot be removed here.
   */
  controllerOwned?: EntityId[];
  /** The controller makes the collection's skills from it, all with `loadPolicy`. */
  image?: string;
  loadPolicy?: SkillLoadPolicy;
  readiness?: Readiness;
  /** The controller is reading the skills of `image`. */
  isEnumerating?: boolean;
  operatorManaged?: boolean;
}

export interface SkillCollectionRequest {
  name: string;
  description: string;
  skills: IdRef[];
  /** In place of `skills`. */
  image?: string;
  loadPolicy?: SkillLoadPolicy;
}

export interface SkillCollectionUpdate extends Omit<
  SkillCollectionRequest,
  "skills"
> {
  skills: IdRefChanges;
}

export interface Model {
  id: EntityId;
  name: string;
  description?: string;
  provider: EntityRef;
  /** The Gateway names no Provider resource. */
  isRuntimeProvider?: boolean;
  model: string;
  contextWindow?: number;
  endpoint?: string;
  verificationStatus: VerificationStatus;
  statusReason?: string;
}

export interface ModelProjection extends Model {
  isOrganizationDefault: boolean;
}

export interface ModelRequest {
  name: string;
  description?: string;
  /** Undefined on an edit that keeps the Gateway's connection. */
  provider?: Pick<Provider, "id" | "providerType" | "endpoint">;
  model: string;
  contextWindow?: number;
}

export type ProviderType = (typeof PROVIDER_TYPES)[number];

export interface Provider {
  id: EntityId;
  name: string;
  description?: string;
  /** A `ProviderType`, or another id when made outside the UI. */
  providerType: string;
  endpoint: string;
  credential?: HubRef;
  verificationStatus: VerificationStatus;
  statusReason?: string;
}

export interface ProviderRequest {
  name: string;
  description?: string;
  providerType: ProviderType;
  endpoint: string;
  credential?: IdRef<number>;
}

export interface AvailableModel {
  id: string;
  displayName: string;
  contextWindow?: number;
}

export interface AgentParameter {
  name: string;
  type: "string" | "number" | "boolean";
  description: string;
  defaultValue?: string;
  required?: boolean;
}

export interface Agent {
  id: EntityId;
  name: string;
  description: string;
  /** The first of its models. The id is empty when it has none. */
  model: EntityRef;
  /** Only of an agent with several: a run then has to name one. */
  otherModels?: EntityRef[];
  skills: EntityRef[];
  skillCollections?: EntityRef[];
  prompt: string;
  capabilities: string[];
  parameters: AgentParameter[];
  readiness?: Readiness;
  /** Installed by the operator: only its model can be changed. */
  operatorManaged?: boolean;
  createTime?: string;
  updateTime?: string;
}

/**
 * What an agent uses. Read from every agent, as the Hub does not check
 * references on delete.
 */
export interface AgentUse extends EntityRef {
  /** Every model it names: `Agent.model` is only the first. */
  modelIds: EntityId[];
  skillIds: EntityId[];
  collectionIds: EntityId[];
  /** False for an agent made outside the Hub (kubectl, GitOps). */
  isListed: boolean;
}

export interface AgentRequest {
  name: string;
  description: string;
  model: IdRef;
  skills: IdRef[];
  skillCollections: IdRef[];
  prompt: string;
  capabilities: string[];
  parameters: AgentParameter[];
}

export interface AgentUpdate extends Partial<
  Omit<AgentRequest, "skills" | "skillCollections">
> {
  skills: IdRefChanges;
  skillCollections: IdRefChanges;
}

export interface AgentTestRunRequest {
  agentId: EntityId;
  applicationId: number;
  task: string;
  /** A run without one fails, unless its agent has exactly one model. */
  modelId?: EntityId;
  /** A run without one fails, unless it pushes nothing. */
  targetBranch?: string;
  /**
   * The values by name. The controller gives a parameter that is left out its
   * default, and one that is empty no value.
   */
  params?: Record<string, string>;
  addedSkills?: IdRef[];
}

/**
 * The result of the run's own verification commands. A run that succeeded can
 * still have failed them.
 */
export type AgentRunVerificationResult =
  "passed" | "failed" | "incomplete" | "notRun" | "notReported" | "unknown";

export interface AgentRunVerification {
  result: AgentRunVerificationResult;
  reason?: string;
  commit?: string;
}

export interface AgentRunPush {
  /** Only `pushed` says that the commits are on the remote. */
  status: "pushed" | "noChanges" | "failed" | "unknown";
  reason?: string;
  branch?: string;
  base?: string;
  commit?: string;
  commits?: number;
}

export interface AgentTestRun {
  id: EntityId;
  agent: EntityRef;
  application?: HubRef;
  task: string;
  phase: RunStatus;
  /** A run that failed before its pod existed never has one. */
  startedAt?: string;
  createdAt?: string;
  /** Only those added for this run. */
  addedSkills?: EntityRef[];
  modelId?: EntityId;
  targetBranch?: string;
  failureReason?: string;
  waitingReason?: string;
  verification?: AgentRunVerification;
  push?: AgentRunPush;
  acpReady?: boolean;
}

export interface PlanStage {
  id: EntityId;
  name: string;
  agent: EntityRef;
  instructions: string;
  requiresApproval: boolean;
  order: number;
}

interface PlanStageRequest {
  id?: EntityId;
  name: string;
  agent: IdRef;
  instructions: string;
  requiresApproval: boolean;
}

export interface MigrationPath {
  archetype: HubRef;
  targetProfile: HubRef;
}

export type SkillOrigin =
  | { kind: "agent"; agent: EntityRef }
  | { kind: "collection"; agent: EntityRef; collection: EntityRef }
  | { kind: "archetype"; archetype: HubRef }
  | { kind: "targetProfile"; targetProfile: HubRef; archetype: HubRef }
  | { kind: "application"; application: HubRef };

export interface StageSkill {
  skill: EntityRef;
  loadPolicy: SkillLoadPolicy;
  from: SkillOrigin[];
  /** A plan cannot exclude a skill of the application itself; a run can. */
  excluded: boolean;
}

export interface StageSkillsGroup {
  order: number;
  name: string;
  agent: EntityRef;
  stageId?: EntityId;
  skills: StageSkill[];
  /** What the stage got is not known, and `skills` is empty. */
  isUnknown?: boolean;
}

export interface EveryStageSkillsGroup {
  /** Absent in the preview of a plan. */
  application?: HubRef;
  skills: StageSkill[];
}

export interface SkillsByStage {
  stages: StageSkillsGroup[];
  everyStage: EveryStageSkillsGroup[];
}

export interface ResolvePlanSkillsRequest {
  stages: { agent: IdRef; name?: string }[];
  /** For the preview of a plan. Ignored with `applications`. */
  targetProfiles?: IdRef<number>[];
  excludedSkills?: IdRef[];
  /** For what the runs of these applications would get. */
  applications?: ResolvePlanSkillsApplication[];
}

export interface ResolvePlanSkillsApplication extends IdRef<number> {
  /** Without one, no target profile skills: the server never picks one. */
  targetProfile?: IdRef<number> | null;
}

export type ResolvePlanSkillsResponse = SkillsByStage;

export interface SkillPlacement {
  /** Absent means every stage. */
  stage?: { order: number; name: string };
  from: SkillOrigin[];
  excluded: boolean;
}

export interface SkillPlan {
  plan: EntityRef;
  placements: SkillPlacement[];
}

export interface SkillPlansResponse {
  /** Without the skills of applications, which are added when a plan runs. */
  plans: SkillPlan[];
}

interface PlanApplicationImpact {
  matching: number;
  applications?: HubRef[];
}

/** Read from every workflow, as the Hub deletes an agent a plan still names. */
export interface PlanAgentUse extends EntityRef {
  agentIds: EntityId[];
  isListed: boolean;
}

export interface MigrationPlan {
  id: EntityId;
  name: string;
  description: string;
  stages: PlanStage[];
  /** Absent when the server does not report them. */
  migrationPaths?: MigrationPath[];
  excludedSkills?: EntityRef[];
  applicationImpact?: PlanApplicationImpact;
  runCount?: number;
  readiness?: PlanReadiness;
  /** Absent also when it cannot be known. */
  runBlocker?: PlanRunBlocker;
  /** The models a run has to name one of. Absent when it names none. */
  runModels?: ModelProjection[];
  operatorManaged?: boolean;
  createTime?: string;
  updateTime?: string;
}

export interface Readiness {
  ready: boolean;
  message?: string;
}

export type PlanReadiness = Readiness;

/** A run waits for a plan that is not ready, and fails on the others. */
export type PlanRunBlocker =
  | { kind: "missingParameter"; agent: EntityRef; parameter: string }
  | { kind: "noModel" }
  | { kind: "modelsUnread" }
  | { kind: "notReady"; message?: string };

export interface MigrationPlanRequest {
  name: string;
  description: string;
  stages: PlanStageRequest[];
  excludedSkills?: IdRef[];
}

export type ConfigurationCheckStatus = "passed" | "issue" | "notEvaluated";

export interface ConfigurationCheck {
  id: string;
  labelKey: string;
  status: ConfigurationCheckStatus;
  detailKey: string;
  detailValues?: Record<string, number | string>;
}

export type ApplicationPreflightStatus = "ready" | "blocked" | "reviewRequired";

/**
 * The adapters derive `AwaitingApproval`; read it through `isAwaitingDecision`.
 */
export type RunStatus = AgentRunPhase | "Canceled" | "AwaitingApproval";

type HumanInterventionState = "none" | "actionRequired";

export interface ApplicationMigrationStageExecution {
  stageName: string;
  phase: RunStatus;
  summary?: string;
  evidence?: string[];
  completedAt?: string;
}

export interface ApplicationMigrationCommit {
  hash: string;
  message: string;
  stageName: string;
  url?: string;
}

export interface ApplicationMigrationResult {
  repositoryName: string;
  targetBranch: string;
  branchUrl?: string;
  commits: ApplicationMigrationCommit[];
}

/** A label with `startId` is all that groups the runs of one start. */
export interface StartPlanRunsRequest {
  /** A retry sends the same value, so the runs it already made are found. */
  startId: string;
  runs: StartPlanRunsRun[];
}

export interface StartPlanRunsRun {
  applicationId: number;
  planId: EntityId;
  targetBranch: string;
  /** Null means that the user chose none. */
  targetProfile?: IdRef<number> | null;
  archetype?: IdRef<number>;
  excludedSkills?: IdRef[];
  /** Every stage runs on it. Absent when the agents settle their own. */
  model?: EntityRef;
}

export interface StartPlanRunsResponse {
  planRuns: string[];
}

export interface ApplicationMigrationPath extends MigrationPath {
  plan?: EntityRef;
}

export interface ApplicationMigrationView {
  configured: boolean;
  /**
   * Set with `archetype` and `plan` when exactly one migration path has a plan.
   */
  targetProfile?: HubRef;
  archetype?: HubRef;
  plan?: EntityRef;
  planRun?: EntityRef;
  /** Can differ from `plan`. */
  planRunPlan?: EntityRef;
  /** Absent when they could not be read. */
  migrationPaths?: ApplicationMigrationPath[];
  preflight?: ApplicationPreflightStatus;
  preflightReason?: string;
  runPhase?: RunStatus;
  currentStage?: string;
  waitingReason?: string;
  /** Why it neither advances nor ends once started. */
  heldReason?: string;
  failureReason?: string;
  intervention: HumanInterventionState;
  skills?: SkillsByStage;
  result?: ApplicationMigrationResult;
  stages: ApplicationMigrationStageExecution[];
  startedAt?: string;
  updatedAt?: string;
}

/** Keyed by application id. */
export type ApplicationMigrationMap = Record<number, ApplicationMigrationView>;

export interface StageMessage {
  role: "user" | "agent";
  content: string;
  timestamp: string;
}

/**
 * The copy the run took when it started: a later edit of the plan does not
 * change it.
 */
export interface StageRun {
  stageId: EntityId;
  name: string;
  agent: EntityRef;
  instructions: string;
  requiresApproval: boolean;
  /** A question nobody answers in time fails the run. */
  asksQuestions?: boolean;
  order: number;
  status: RunStatus;
  startedAt?: string;
  completedAt?: string;
  approvedAt?: string;
  /**
   * Stays once decided, so that the wait does not count in the run's duration.
   */
  awaitingSince?: string;
  /** Why the stage failed. */
  output?: string;
  commits?: ApplicationMigrationCommit[];
  /** Pending, but no longer waiting for an earlier stage. */
  starting?: boolean;
  /** Any other ended stage had an agent run, which may be deleted since. */
  agentNeverStarted?: boolean;
}

export interface PlanRun {
  /** The workflow run's `metadata.name`, which routes use. */
  name: string;
  plan: EntityRef;
  application?: HubRef;
  status: RunStatus;
  targetBranch?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  /** Absent for a run made outside the UI. */
  startLabel?: string;
  waitingReason?: string;
  /** Why it neither advances nor ends once started. */
  heldReason?: string;
  failureReason?: string;
  stageRuns: StageRun[];
  targetProfile?: HubRef | null;
  archetype?: HubRef;
  /** Absent for a run whose agents ran on their own models. */
  modelId?: EntityId;
  /** Beyond those the plan excludes. */
  excludedSkills?: EntityRef[];
  /** Only on a run read by itself. */
  skills?: SkillsByStage;
}

export type ApplicationMigrationDisplayStatus =
  | "notConfigured"
  | "preflightReady"
  | "preflightBlocked"
  | "reviewRequired"
  | "pending"
  | "running"
  | "actionRequired"
  | "succeeded"
  | "failed"
  | "canceled";
