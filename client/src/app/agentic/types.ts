import type { AgentRunPhase } from "@app/api/agentic/contract";
import { Ref } from "@app/api/models";

/**
 * Opaque identifier of an agentic entity (Skill, Skill collection, Model,
 * Provider, Agent, Plan, Plan run, Agent test run, Plan stage).
 *
 * The UI must treat it as an opaque string: never parse it, never do math on
 * it, never mint one. The server assigns ids on create.
 *
 * The mock's fixtures use numeric-looking values ("1", "2", ...). The real
 * agentic backend addresses resources by
 * Kubernetes `metadata.name` (DNS-1123, e.g. `java-ee-to-quarkus`); the
 * integration adapter maps `metadata.name` to `id` and a display name to
 * `name`.
 */
export type EntityId = string;

/** Reference to another agentic entity. The server owns `name` (it follows renames). */
export interface EntityRef {
  id: EntityId;
  name: string;
}

/**
 * Reference used in request payloads: id only. The server resolves names, so a
 * client can never write a stale name into a relationship.
 */
export interface IdRef<T extends EntityId | number = EntityId> {
  id: T;
}

/**
 * Reference to a Hub entity (application, archetype, target profile, identity).
 * These keep Hub's numeric ids.
 */
export type HubRef = Ref;

/**
 * Server-owned connection verification state of a Model or Provider.
 * `notVerified` is usable but unchecked: the controller has nothing to
 * probe for its provider (`VerificationSkipped`). Agents can use a
 * `verified` or `notVerified` one (`isUsableModel`).
 */
export type VerificationStatus =
  | "verified"
  | "notVerified"
  | "unreachable"
  | "pending";

/** Request body for a create or update: the user-editable fields only. */
export type WithId<T> = T & { id: EntityId };

// ---------------------------------------------------------------------------
// Skills and Skill collections
// ---------------------------------------------------------------------------

export type SkillSourceType = "inline" | "git" | "oci";

/**
 * How an agent loads a Skill (SkillCard `spec.type`): `rule` is pasted into
 * every prompt ("Always followed"); `skill` is offered by name and
 * description and the agent opens it when relevant ("Available when
 * needed"). Absent means `skill`, the CRD default.
 */
export type SkillLoadPolicy = "rule" | "skill";

export type SkillAssociationScope =
  | "agent"
  | "archetype"
  | "targetProfile"
  | "application";

/** Hub-owned scopes reference Hub entities (numeric ids). */
export type HubSkillAssociationScope = Exclude<SkillAssociationScope, "agent">;

export type SkillAssociation =
  | { scope: "agent"; resource: EntityRef }
  | { scope: HubSkillAssociationScope; resource: HubRef };

export type HubSkillAssociation = Extract<
  SkillAssociation,
  { scope: HubSkillAssociationScope }
>;

export type SkillAssociationRequest =
  | { scope: "agent"; resource: IdRef }
  | { scope: HubSkillAssociationScope; resource: IdRef<number> };

export interface Skill {
  id: EntityId;
  name: string;
  description: string;
  sourceType: SkillSourceType;
  content?: string;
  repoUrl?: string;
  repoBranch?: string;
  /**
   * The directory that holds the skill in its Git repository or OCI image
   * (`spec.subPath`); absent for the root.
   */
  repoPath?: string;
  imageRef?: string;
  /** Absent means `skill` (the CRD default). */
  loadPolicy?: SkillLoadPolicy;
  associations?: SkillAssociation[];
  /**
   * Server-derived: the card's Ready condition, with the controller's
   * message when not ready ("inline content is not a valid skill: ..."); an
   * image skill whose image cannot be found (Resolvable False) reads not
   * ready too. Absent until the controller reports it for the current spec.
   */
  readiness?: Readiness;
  /**
   * Server-derived: a key for the spec whose readiness the controller has
   * not reported yet (after a create or an edit), so the UI reads it again
   * until it does (`toReadinessPending`).
   */
  readinessPending?: string;
  /**
   * Server-owned. True for a built-in object the agentic operator installs
   * and reconciles (label `app.kubernetes.io/managed-by:
   * agentic-controller-defaults`): it reverts edits and recreates deletes, so
   * render it read-only. The mock never sets it.
   */
  operatorManaged?: boolean;
  /**
   * Server-owned. The skill collection whose image the controller enumerated
   * into this card (label `konveyor.io/skillcollection`). Each enumeration
   * rewrites the card and deleting the collection deletes it, so render it
   * read-only.
   */
  generatedBy?: EntityId;
  /** Server-owned. */
  createTime?: string;
  /** Server-owned. */
  updateTime?: string;
}

export interface SkillRequest {
  name: string;
  description: string;
  sourceType: SkillSourceType;
  content?: string;
  repoUrl?: string;
  repoBranch?: string;
  /** The skill's directory in a Git repository or an OCI image. */
  repoPath?: string;
  imageRef?: string;
  /** Absent means `skill` (the CRD default). */
  loadPolicy?: SkillLoadPolicy;
  /**
   * Every association of the skill. Absent (not known) leaves them all as
   * they are, with nothing read or written; `[]` removes them all.
   */
  associations?: SkillAssociationRequest[];
}

/**
 * A skill a collection names by its Git repository or OCI image instead of a
 * skill (an `image` or `source` entry): it has no SkillCard, and the UI shows
 * it read-only.
 */
export interface SkillCollectionSourceEntry {
  /** The entry's name. */
  name: string;
  sourceType: Exclude<SkillSourceType, "inline">;
  /** The repository URL or image reference. */
  location: string;
}

export interface SkillCollection {
  id: EntityId;
  name: string;
  description: string;
  /** The skills the collection names, and those it enumerates from an image. */
  skills: EntityRef[];
  /**
   * Server-owned. The skills the collection names by their repository or
   * image, with no SkillCard (set with kubectl or GitOps): read-only, kept
   * on every save.
   */
  sourceEntries?: SkillCollectionSourceEntry[];
  /**
   * The OCI image the controller enumerates into the collection's skills
   * (`spec.image`). Its `skills` are then the cards it generates, and its
   * members cannot be edited here.
   */
  image?: string;
  /**
   * Server-derived: the collection's Ready condition, with the controller's
   * message when not ready (a member skill not ready, or an image that could
   * not be enumerated). Absent until the controller reports it for the
   * current spec, and while it reads the skills of `image`.
   */
  readiness?: Readiness;
  /**
   * Server-derived: a key for the spec whose readiness the controller has
   * not reported yet (after a create or an edit), so the UI reads it again
   * until it does (`toReadinessPending`).
   */
  readinessPending?: string;
  /**
   * Server-derived: true while the controller reads the skills of `image`
   * (Ready False, reason `Enumerating`), after a create or a spec change.
   * The Agents that use the collection wait meanwhile.
   */
  isEnumerating?: boolean;
  /**
   * Server-owned. True for a built-in object the agentic operator installs
   * and reconciles (label `app.kubernetes.io/managed-by:
   * agentic-controller-defaults`): it reverts edits and recreates deletes, so
   * render it read-only. The mock never sets it.
   */
  operatorManaged?: boolean;
}

export interface SkillCollectionRequest {
  name: string;
  description: string;
  skills: IdRef[];
}

/**
 * The skills and skill collections an Agent names. Read from every Agent on
 * the Hub, so a delete check also counts the Agents the Agents list leaves
 * out (the Hub does not check references on delete).
 */
export interface AgentSkillUse extends EntityRef {
  skillIds: EntityId[];
  collectionIds: EntityId[];
  /**
   * False for an Agent the Agents list leaves out: one created outside the
   * Hub (kubectl, GitOps), without the `konveyor.io/managed` label.
   */
  isListed: boolean;
}

// ---------------------------------------------------------------------------
// Models (controller Gateway) and Providers
// ---------------------------------------------------------------------------

export interface Model {
  id: EntityId;
  name: string;
  description?: string;
  provider: EntityRef;
  /** Provider model identifier, e.g. `claude-sonnet-4-6`. */
  model: string;
  endpoint?: string;
  credential?: HubRef;
  /** Server-owned. */
  verificationStatus: VerificationStatus;
  /** Server-owned. */
  lastVerified?: string;
  /** Server-owned. */
  statusReason?: string;
}

export interface ModelProjection extends Model {
  /**
   * Server-owned. Change it with `PUT /hub/settings/agentic.gateway.default`
   * (`setDefaultModel`).
   */
  isOrganizationDefault: boolean;
}

export interface ModelRequest {
  name: string;
  description?: string;
  provider: IdRef;
  model: string;
  endpoint?: string;
  credential?: IdRef<number>;
}

export type ProviderType =
  | "anthropic"
  | "azure_openai"
  | "vertex"
  | "ollama"
  | "openai"
  | "other";

export interface Provider {
  id: EntityId;
  name: string;
  description?: string;
  providerType: ProviderType;
  endpoint: string;
  credential?: HubRef;
  /** Server-owned. */
  verificationStatus: VerificationStatus;
  /** Server-owned. */
  lastVerified?: string;
  /** Server-owned. */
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
}

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

export interface AgentParameter {
  name: string;
  type: "string" | "number" | "boolean";
  description: string;
  defaultValue?: string;
}

export interface Agent {
  id: EntityId;
  name: string;
  description: string;
  model: EntityRef;
  skills: EntityRef[];
  skillCollections?: EntityRef[];
  prompt: string;
  capabilities: string[];
  parameters: AgentParameter[];
  /**
   * Server-derived: the Agent's Ready condition (its Model, skills and
   * skill collections are Ready), with the controller's message when not
   * ("SkillCard \"x\" is not Ready"). Absent until the controller reports
   * it for the current spec.
   */
  readiness?: Readiness;
  /**
   * Server-derived: a key for the spec whose readiness the controller has
   * not reported yet (after a create or an edit), so the UI reads it again
   * until it does (`toReadinessPending`).
   */
  readinessPending?: string;
  /**
   * Server-owned. True for a built-in object the agentic operator installs
   * and reconciles (label `app.kubernetes.io/managed-by:
   * agentic-controller-defaults`): it reverts edits and recreates deletes, so
   * render it read-only. The mock never sets it.
   */
  operatorManaged?: boolean;
  /** Server-owned. */
  createTime?: string;
  /** Server-owned. */
  updateTime?: string;
}

/**
 * The Models an Agent names: every Gateway in its `spec.gateways`, where
 * `Agent.model` is only the first. Read from every Agent on the Hub, so a
 * Model's usage counts Agents the Agents list leaves out too.
 */
export interface AgentModelUse extends EntityRef {
  modelIds: EntityId[];
  /**
   * False for an Agent the Agents list leaves out: one created outside the
   * Hub (kubectl, GitOps), without the `konveyor.io/managed` label.
   */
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

export interface AgentTestRunRequest {
  agentId: EntityId;
  applicationId: number;
  task: string;
  /**
   * The Model (controller Gateway) to run on: AgentRun `spec.gateway`. The
   * controller defaults it only when the Agent declares exactly one Gateway;
   * otherwise a run without it fails validation. The Test agent dialog sends
   * the Agent's own Model, when it has one (the mock ignores it).
   */
  modelId?: EntityId;
  /**
   * Branch the agent pushes its commits to: env `TARGET_BRANCH`, which the
   * migration harness requires (a run without it fails at once). The Test
   * agent dialog always sends one.
   */
  targetBranch?: string;
  /**
   * Agent parameter values by parameter name: AgentRun `spec.params`.
   * Required Agent parameters must be present. Not collected by the UI yet
   * (the mock ignores it).
   */
  params?: Record<string, string>;
  /**
   * Skills added to the Agent's own skills (and its skill collections' skills)
   * for this run only; the Agent is not changed. No AgentRun field holds them
   * yet (proposed: a run-level `spec.skillCards[]` that `resolveSkillVolumes`
   * merges after the Agent's own), so the Hub client refuses a request that
   * sets them. A skill the Agent already has adds nothing.
   */
  addedSkills?: IdRef[];
}

/**
 * The controller's verdict on the tree an agent run pushed: whether the
 * harness re-ran the commands of the plan's Verification section on it and
 * they passed. Only `passed` is a measured pass. `notRun` means the harness
 * measured nothing (it says why), `notReported` that the run reported no
 * verification, and `unknown` a verdict this UI does not know, which
 * claims nothing. It never changes the run's phase: a Succeeded run may be
 * not verified.
 */
export type AgentRunVerificationResult =
  | "passed"
  | "failed"
  | "incomplete"
  | "notRun"
  | "notReported"
  | "unknown";

/** An agent run's verification (`runVerification`). */
export interface AgentRunVerification {
  result: AgentRunVerificationResult;
  /** The harness's own reason, such as the command that failed or why nothing ran. */
  reason?: string;
  /** The commit the result describes: the tip of the branch the run pushed. */
  commit?: string;
}

export interface AgentTestRun {
  id: EntityId;
  /**
   * What the UI calls the run. The Hub has no run number: there it is the
   * AgentRun `metadata.name`, as a plan run's name is.
   */
  name: string;
  agent: EntityRef;
  /** Absent when the run names no application. */
  application?: HubRef;
  task: string;
  phase: RunStatus;
  /**
   * When the run started (`status.startTime`). Absent until it starts; a
   * run that failed before its pod existed never has one.
   */
  startedAt?: string;
  /** When the run was created: what a list sorts a run that never started by. */
  createdAt?: string;
  /**
   * The skills the request added for this run only (`AgentTestRunRequest.
   * addedSkills`), not every skill the run had. Absent or empty when none
   * were added; the Hub adapter leaves it absent.
   */
  addedSkills?: EntityRef[];
  /** The branch the agent pushes its commits to; absent when the run names none. */
  targetBranch?: string;
  /** Why the run failed (`runFailureReason`); only for a failed run that says. */
  failureReason?: string;
  /**
   * Why the run has not started (`waitingReason`), such as its Agent not
   * being Ready or its sandbox pod not running yet; only while it is
   * Pending.
   */
  waitingReason?: string;
  /** The verdict on the tree it pushed (`runVerification`); absent until the run ends. */
  verification?: AgentRunVerification;
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

export interface PlanStage {
  /** Server-assigned and stable across Plan edits. */
  id: EntityId;
  name: string;
  agent: EntityRef;
  instructions: string;
  requiresApproval: boolean;
  /** 1-based position. Server-owned: derived from the request array order. */
  order: number;
}

interface PlanStageRequest {
  /** Id of an existing stage to keep; omit for a new stage. */
  id?: EntityId;
  name: string;
  agent: IdRef;
  instructions: string;
  requiresApproval: boolean;
}

/**
 * A migration path: one target profile and the archetype that owns it (a
 * target profile belongs to exactly one archetype).
 */
export interface MigrationPath {
  archetype: HubRef;
  targetProfile: HubRef;
}

/** Where one skill a stage gets comes from. Refs only; the UI writes the words. */
export type SkillOrigin =
  | { kind: "agent"; agent: EntityRef }
  | { kind: "collection"; agent: EntityRef; collection: EntityRef }
  | { kind: "archetype"; archetype: HubRef }
  | { kind: "targetProfile"; targetProfile: HubRef; archetype: HubRef }
  | { kind: "application"; application: HubRef };

/** One Skill a stage (or every stage) gets. */
export interface StageSkill {
  skill: EntityRef;
  loadPolicy: SkillLoadPolicy;
  /**
   * Every way it reaches this group, deduplicated, ordered agent, collection,
   * archetype, target profile, application.
   */
  from: SkillOrigin[];
  /**
   * The plan excludes it (never when one origin is the application itself),
   * or, in a run snapshot, the run does (`PlanRun.excludedSkills`, whatever
   * the origin).
   */
  excluded: boolean;
}

/** What one stage's agent gets: its own skills and its collections' skills. */
export interface StageSkillsGroup {
  /** 1-based. */
  order: number;
  /** The stage name. */
  name: string;
  agent: EntityRef;
  /** Set in run snapshots: the stage run's `stageId`. */
  stageId?: EntityId;
  /** The stage agent's own skills and its collections' skills. */
  skills: StageSkill[];
}

/** Context skills: every stage gets them. */
export interface EveryStageSkillsGroup {
  /**
   * The application these belong to. Absent in a plan preview: then they
   * come from the preview's target profiles and their archetypes
   * (`ResolvePlanSkillsRequest.targetProfiles`).
   */
  application?: HubRef;
  /** Archetype, target profile and application skills. */
  skills: StageSkill[];
}

/** What each stage gets, per stage, plus the skills every stage gets. */
export interface SkillsByStage {
  stages: StageSkillsGroup[];
  everyStage: EveryStageSkillsGroup[];
}

/**
 * A draft plan to resolve skills for: the parts of a `MigrationPlanRequest`
 * that decide its skills, so a full request is a valid body. Stages without
 * an agent are left out by the client.
 */
export interface ResolvePlanSkillsRequest {
  /** In stage order; `name` labels the stage group (absent: ""). */
  stages: { agent: IdRef; name?: string }[];
  /**
   * The plan preview's context: these target profiles and the archetypes
   * that own them (a saved plan sends its `migrationPaths`). Absent or empty:
   * no archetype or target profile skills. Ignored with `applications`.
   */
  targetProfiles?: IdRef<number>[];
  excludedSkills?: IdRef[];
  /**
   * Resolve for these applications: one `everyStage` group per application,
   * from its archetypes, the target profile picked for it and its own
   * attachments. Absent: the plan preview (one `everyStage` group from
   * `targetProfiles`).
   */
  applications?: ResolvePlanSkillsApplication[];
}

/** One application of a `ResolvePlanSkillsRequest`. */
interface ResolvePlanSkillsApplication extends IdRef<number> {
  /**
   * The target profile a run picks for this application: a profile of one of
   * its archetypes (`ApplicationMigrationView.migrationPaths`). Absent: the
   * application's default path (`ApplicationMigrationView.targetProfile`),
   * or none when it has no default. Null: no target profile, so no target
   * profile skills (a plan that none of the application's profiles uses).
   */
  targetProfile?: IdRef<number> | null;
}

/** The per-stage resolution of a draft plan. */
export type ResolvePlanSkillsResponse = SkillsByStage;

/** Where one Skill sits in a plan's resolution. */
export interface SkillPlacement {
  /** The stage that gets it; absent means every stage. */
  stage?: { order: number; name: string };
  from: SkillOrigin[];
  excluded: boolean;
}

/**
 * A migration plan whose resolution (the plan preview, without
 * applications) includes one Skill.
 */
export interface SkillPlan {
  plan: EntityRef;
  /** One per stage that gets the Skill, plus one for every stage. */
  placements: SkillPlacement[];
}

export interface SkillPlansResponse {
  /**
   * One entry per migration plan whose plan preview resolves the Skill, in
   * plan name order. Application skills are not included: they are added
   * per application when a plan runs.
   */
  plans: SkillPlan[];
}

interface PlanApplicationImpact {
  matching: number;
  /**
   * Server-derived: the applications counted in `matching`, in name order.
   * Absent on a server that only counts them.
   */
  applications?: HubRef[];
}

/**
 * The Agents a plan's stages name, read from every AgentWorkflow on the Hub
 * (the plans list shows only those labelled `konveyor.io/managed`): an
 * Agent's Delete check, since the Hub deletes an Agent a plan still names.
 */
export interface PlanAgentUse extends EntityRef {
  agentIds: EntityId[];
  /**
   * False for a workflow the plans list leaves out: one created outside the
   * Hub (kubectl, GitOps), without the `konveyor.io/managed` label.
   */
  isListed: boolean;
}

export interface MigrationPlan {
  id: EntityId;
  name: string;
  description: string;
  stages: PlanStage[];
  /**
   * Server-derived, read-only: the target profiles whose migration plan is
   * this plan, each with its archetype, sorted by archetype name, then
   * profile name. Empty: no target profile uses the plan. Absent when the
   * backend does not report it. Set from the target profile side
   * (`assignPlanToTargetProfile`), never by a plan write.
   */
  migrationPaths?: MigrationPath[];
  /**
   * Skills this Plan turns off: no stage of its runs gets them, whatever
   * source they come through. Absent when the Plan excludes nothing (and on a
   * backend without exclusions).
   */
  excludedSkills?: EntityRef[];
  /**
   * Server-derived: applications with a migration path whose target profile
   * uses this Plan (the applications it can migrate).
   */
  applicationImpact?: PlanApplicationImpact;
  /** Server-derived: number of plan runs that use this Plan. */
  runCount?: number;
  /**
   * Server-derived: whether every stage's Agent exists and is Ready (the
   * workflow's Ready condition), with the controller's message when not
   * ("stage \"assess\": Agent \"assessor\" is not Ready"). Absent when the
   * backend has not reported it.
   */
  readiness?: PlanReadiness;
  /**
   * Server-derived: a key for the spec whose readiness the controller has
   * not reported yet (after a create or an edit), so the UI reads it again
   * until it does (`toReadinessPending`).
   */
  readinessPending?: string;
  /**
   * A stage Agent that declares no Model (controller Gateway) or several, or
   * has a required parameter without a default: a run of the plan that sets
   * neither fails on that stage. Else the plan not Ready (`readiness`): a
   * run waits without starting. Absent when none holds, or when the Agents
   * cannot be read and the plan's Ready condition is not reported.
   */
  runBlocker?: PlanRunBlocker;
  /**
   * Server-owned. True for a built-in object the agentic operator installs
   * and reconciles (label `app.kubernetes.io/managed-by:
   * agentic-controller-defaults`): it reverts edits and recreates deletes, so
   * render it read-only. The mock never sets it.
   */
  operatorManaged?: boolean;
  /** Server-owned. */
  createTime?: string;
  /** Server-owned. */
  updateTime?: string;
}

/** A Hub object's Ready condition: not ready with the controller's message. */
export interface Readiness {
  ready: boolean;
  message?: string;
}

export type PlanReadiness = Readiness;

/**
 * What stops a run of a plan (`MigrationPlan.runBlocker`), the first found
 * stage by stage: a stage Agent without a Model (`noModel`) or with several
 * (`severalModels`, its gateway names) when the run sets none, a stage
 * Agent parameter that is required, has no default and is not set by the
 * run (`missingParameter`); else the plan not Ready (a run would wait
 * without starting), with the controller's message. The controller fails
 * the stage's AgentRun on the first three (InvalidGateway, InvalidParams).
 */
export type PlanRunBlocker =
  | { kind: "noModel"; agent: EntityRef }
  | { kind: "severalModels"; agent: EntityRef; models: string[] }
  | { kind: "missingParameter"; agent: EntityRef; parameter: string }
  | { kind: "notReady"; message?: string };

export interface MigrationPlanRequest {
  name: string;
  description: string;
  stages: PlanStageRequest[];
  /** Skills to turn off for every stage. Absent or empty: none. */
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

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

export type ApplicationPreflightStatus = "ready" | "blocked" | "reviewRequired";

/**
 * The status of a run, a stage run or an agent run: the controller phase, or
 * `AwaitingApproval` while a stage waits for a decision. The controller has
 * no such phase (on today's backend a pending approval is an ACP permission
 * request on the running stage; see `stageApproval` and `liveApprovals` in
 * `capabilities.ts`), so it is a domain status the adapters derive; read it
 * through `isAwaitingDecision`.
 */
export type RunStatus = AgentRunPhase | "AwaitingApproval";

type HumanInterventionState = "none" | "actionRequired";

export interface ApplicationMigrationStageExecution {
  stageName: string;
  phase: RunStatus;
  summary?: string;
  evidence?: string[];
  completedAt?: string;
}

interface ApplicationMigrationAction {
  title: string;
  description: string;
  risk: "low" | "medium" | "high";
  requestedAction: string;
}

export interface ApplicationMigrationCommit {
  hash: string;
  message: string;
  stageName: string;
  url?: string;
  /**
   * The application whose agent run made the commit, in a run on several
   * applications (each application's agent run commits to its own
   * repository). Absent in a run on one application.
   */
  application?: HubRef;
}

export interface ApplicationMigrationResult {
  repositoryName: string;
  targetBranch: string;
  branchUrl?: string;
  commits: ApplicationMigrationCommit[];
}

export interface StartApplicationMigrationsRequest {
  applicationIds: number[];
  planSelection: "recommended" | "single";
  /** Required when `planSelection` is `single`. */
  planId?: EntityId;
  targetBranch: string;
  /**
   * The Model (controller Gateway) every run uses: AgentWorkflowRun
   * `spec.gateway`, which feeds each stage. Required by the controller when a
   * stage Agent declares no Gateway or several (the shipped defaults declare
   * none). Not collected by the UI yet (the mock keeps it as posted but does
   * not act on it).
   */
  modelId?: EntityId;
  /**
   * Workflow parameter values by name: AgentWorkflowRun `spec.params`. Not
   * collected by the UI yet (the mock keeps it as posted but does not act on
   * it).
   */
  params?: Record<string, string>;
  /**
   * The target profile each listed application runs on, picked in the Run
   * migration plan dialog (`ResolvePlanSkillsApplication.targetProfile`:
   * null is none). With "recommended" the pick also decides the plan: the
   * plan that target profile uses. An application left out runs on its
   * default path with "recommended" (409 when it has several runnable paths
   * and so no default), and with "single" on its only path whose profile
   * uses the plan (none: no target profile; several: 409, a pick is needed,
   * as with "recommended").
   */
  targetProfiles?: {
    application: IdRef<number>;
    targetProfile: IdRef<number> | null;
  }[];
  /**
   * Skills excluded for this start only, per plan run it creates (`plan`):
   * added to the plan's own exclusions, for every stage and application of
   * that run, an application's own skills included. Absent or empty: none.
   */
  excludedSkills?: { plan: IdRef; skills: IdRef[] }[];
}

export interface StartApplicationMigrationsResponse {
  /** The plan runs the server created: one per resolved Plan. */
  planRuns: EntityRef[];
}

/**
 * A migration path an application can migrate on (a target profile of one of
 * its archetypes), with the plan that profile uses.
 */
export interface ApplicationMigrationPath extends MigrationPath {
  /** The migration plan the target profile uses; absent: none. */
  plan?: EntityRef;
}

/** The migration plan a dialog opened from that plan runs. */
export interface PreflightFixedPlan {
  id: EntityId;
  name: string;
  /** Shown in the description when the plan has one. */
  targetProfile?: string;
}

export interface ApplicationMigrationView {
  /** At least one of the application's migration paths has a plan. */
  configured: boolean;
  /**
   * The target profile of the application's default path: its only path
   * whose target profile uses a plan. Absent when none or several do.
   */
  targetProfile?: HubRef;
  /** The archetype of the default path (`targetProfile`). */
  archetype?: HubRef;
  /**
   * The plan of the default path: what a run without a target profile pick
   * uses. Absent when the application has no path with a plan, or several
   * (then a run needs a pick). Never the latest run's plan.
   */
  plan?: EntityRef;
  /** The application's latest plan run, if it has one. */
  planRun?: EntityRef;
  /** The plan `planRun` used (it can differ from `plan`). */
  planRunPlan?: EntityRef;
  /**
   * Every target profile of the application's archetypes (archetype order,
   * then profile order), each with the plan it uses: what a run can pick
   * from. Absent when the server does not report it: the run uses
   * `targetProfile` and `plan`, with no choice.
   */
  migrationPaths?: ApplicationMigrationPath[];
  preflight?: ApplicationPreflightStatus;
  preflightReason?: string;
  runPhase?: RunStatus;
  currentStage?: string;
  /**
   * Why the application's latest run has not started (`waitingReason`),
   * such as its migration plan not being Ready; only while it is Pending.
   */
  waitingReason?: string;
  /**
   * Why the application's latest run, started, neither advances nor ends
   * (`heldReason`), such as its migration plan turning not Ready.
   */
  heldReason?: string;
  /**
   * Why the application's latest run failed when no stage says
   * (`workflowRunFailureReason`), such as its migration plan deleted.
   */
  failureReason?: string;
  intervention: HumanInterventionState;
  action?: ApplicationMigrationAction;
  /**
   * What each stage of `plan` gets for this application, with one
   * `everyStage` group for this application (on the default path's target
   * profile, none without a default). Without a plan, `stages` is empty and
   * only the context skills are listed.
   */
  skills?: SkillsByStage;
  result?: ApplicationMigrationResult;
  stages: ApplicationMigrationStageExecution[];
  startedAt?: string;
  updatedAt?: string;
}

/** Keyed by Hub application id. */
export type ApplicationMigrationMap = Record<number, ApplicationMigrationView>;

export interface StageMessage {
  role: "user" | "agent";
  content: string;
  timestamp: string;
}

/**
 * One stage of a plan run. The stage definition (name, agent, instructions,
 * approval gate) is a snapshot taken when the run started, so later Plan edits
 * never change or break an existing run.
 */
export interface StageRun {
  stageId: EntityId;
  name: string;
  agent: EntityRef;
  instructions: string;
  requiresApproval: boolean;
  order: number;
  status: RunStatus;
  startedAt?: string;
  completedAt?: string;
  approvedAt?: string;
  /**
   * Since when the stage has waited for a decision; set only while its
   * status is `AwaitingApproval`. Its duration stops there.
   */
  awaitingSince?: string;
  output?: string;
  commits?: ApplicationMigrationCommit[];
  /**
   * Each application's own part of the stage, in the run's application
   * order: its status for the stage, which `status` aggregates, and whether
   * its own workflow run has ended. Absent when the server does not tell
   * the applications apart.
   */
  applicationStatuses?: StageApplicationStatus[];
  /**
   * Pending, but the controller has created the agent run of an
   * application whose run goes on: the stage is starting (its sandbox or
   * its Agent is not ready yet), not waiting for an earlier stage.
   */
  starting?: boolean;
}

/** One application's part of a stage run (`StageRun.applicationStatuses`). */
export interface StageApplicationStatus {
  applicationId: number;
  /** Its status for the stage: Pending until its agent run starts. */
  status: RunStatus;
  /**
   * Its own workflow run has ended. A Pending part then never runs
   * ("Not run"), while other applications may still run the stage.
   */
  runEnded: boolean;
  /**
   * Why its own workflow run, started, neither advances nor ends (its
   * `heldReason`), on the stage it is held at: its first stage that has not
   * succeeded, as the controller picks it. Its AgentRun may not exist
   * (AgentRunCreationFailed).
   */
  heldReason?: string;
  /**
   * Why its own workflow run failed when no stage AgentRun says
   * (`workflowRunFailureReason`, such as AgentRunDeleted), on its failed
   * part only.
   */
  failureReason?: string;
}

export interface PlanRun {
  id: EntityId;
  name: string;
  planId: EntityId;
  planName: string;
  applications: HubRef[];
  status: RunStatus;
  targetBranch: string;
  startedAt: string;
  completedAt?: string;
  /**
   * Why the run has not started (`waitingReason` of its first application
   * run that gives one), such as its migration plan not being Ready; only
   * while it is Pending.
   */
  waitingReason?: string;
  /**
   * Why the run, started, neither advances nor ends (`heldReason` of its
   * first application run that gives one), such as its migration plan
   * turning not Ready; only while it has not ended.
   */
  heldReason?: string;
  /**
   * Why the run failed when no stage says (`workflowRunFailureReason` of
   * its first application run that gives one), such as its migration plan
   * deleted or a stage's agent run deleted; only once it failed.
   */
  failureReason?: string;
  /**
   * The controller has started none of its application runs (none has a
   * start time) and the run has not ended: it waits for its plan to be
   * Ready, and has run nothing. Such a run may be deleted.
   */
  notStarted?: boolean;
  stageRuns: StageRun[];
  /**
   * Snapshot at start, computed by the server's skill resolver: what each
   * stage got (`stageId` set) and one `everyStage` group per application.
   * Its rows are marked excluded by the plan's exclusions and by the run's
   * own (`excludedSkills`).
   */
  skills?: SkillsByStage;
  /**
   * Skills this run excluded on its own when it started, beyond the plan's
   * (`StartApplicationMigrationsRequest.excludedSkills`), in name order.
   * Absent when it excluded none (and on a server that does not report it).
   */
  excludedSkills?: EntityRef[];
  /**
   * The target profile each application ran on, settled when the run was
   * created (the start request's `targetProfiles` pick, else the
   * application's path that uses the run's plan): one entry per
   * application, in `applications` order. Absent on a server that does not
   * report it, never "no target profile".
   */
  targetProfiles?: PlanRunTargetProfile[];
}

/** The migration path one application of a plan run ran on. */
export interface PlanRunTargetProfile {
  application: HubRef;
  /** Null: the run used no target profile (no target profile skills). */
  targetProfile: HubRef | null;
  /** The archetype that owns `targetProfile`; absent when null or unknown. */
  archetype?: HubRef;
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
  | "failed";
