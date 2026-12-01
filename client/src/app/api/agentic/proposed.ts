/**
 * Fields and resources the agentic controller and the Hub do not serve yet,
 * proposed upstream or by this UI. Each cites its proposal or the capability
 * that gates it (`agentic/capabilities.ts`). `contract.ts` holds the merged
 * CRD types only; the adapters read these fields leniently, as absent on
 * every controller today, and write them only while their capability is on
 * (the Hub decodes strictly). Routes are in `PROPOSED_AGENTIC_PATHS`.
 */
import type {
  ApplicationMigrationView,
  ResolvePlanSkillsRequest,
  SkillPlansResponse,
  SkillsByStage,
} from "../../agentic/types";

import type {
  AgentResource,
  AgentResourceSpec,
  AgentRun,
  AgentRunSpec,
  AgentRunStatus,
  AgentWorkflow,
  AgentWorkflowRun,
  AgentWorkflowRunStageStatus,
  AgentWorkflowRunStatus,
  AgentWorkflowSpec,
  AgentWorkflowStage,
  Condition,
  Gateway,
  ObjectMeta,
  SkillCollection,
  SkillCollectionSpec,
} from "./contract";

/**
 * Typed run usage, proposed in agentic-controller PR 282 (usage telemetry
 * ADR, open: https://github.com/konveyor/agentic-controller/pull/282): the
 * controller parses `terminationData.usage` into `AgentRunStatus.usage` (and
 * copies it to the workflow run stage). Every field is optional; absent
 * means not reported. Counts are int64 in Go; `cost` is a decimal string
 * like `ExecutionSpec.maxCost`.
 */
export interface RunUsage {
  inputTokens?: number;
  outputTokens?: number;
  peakContextUsed?: number;
  compactions?: number;
  contextUsed?: number;
  contextSize?: number;
  turnsUsed?: number;
  cost?: string;
  currency?: string;
  model?: string;
}

/**
 * `AgentRunStatus` with the proposed typed usage (`konveyor/agentic-controller`
 * PR 282) and
 * `displayName` (`entityDescriptions`): the name the Hub gives a run it
 * numbers ("Test run #9001"). Absent, a run is shown by its name.
 */
export interface ProposedAgentRunStatus extends AgentRunStatus {
  usage?: RunUsage;
  displayName?: string;
}

/**
 * `AgentRunSpec` with `skillCards` (`agentTestRunAddedSkills`): SkillCards
 * this run mounts after its Agent's own, for this run only.
 */
export interface ProposedAgentRunSpec extends AgentRunSpec {
  skillCards?: { ref: string }[];
}

/** An AgentRun as the adapters read it: merged fields plus the proposed ones. */
export interface ProposedAgentRun extends Omit<AgentRun, "spec" | "status"> {
  spec: ProposedAgentRunSpec;
  status?: ProposedAgentRunStatus;
}

// ------------------------------------------------- configuration plane

/**
 * A display name and a description in the spec (`entityDescriptions`). The
 * Hub copies only `spec` on update, so only spec fields can be edited after
 * create; the create-time `konveyor.io/display-name` annotation is read when
 * `displayName` is absent.
 */
export interface ProposedDescribedSpec {
  displayName?: string;
  description?: string;
}

/** A Hub reference as the agentic CRDs would hold one. */
export interface HubIdentityRef {
  id: number;
  name?: string;
}

/**
 * Agent spec with the proposed fields: `displayName` and `description`
 * (`entityDescriptions`) and `capabilities` (`agentCapabilities`).
 */
export interface ProposedAgentSpec
  extends AgentResourceSpec,
    ProposedDescribedSpec {
  capabilities?: string[];
}

export interface ProposedAgentResource extends Omit<AgentResource, "spec"> {
  spec: ProposedAgentSpec;
}

/**
 * Gateway spec with the proposed fields: `displayName` and `description`
 * (`entityDescriptions`) and `identity`, the Hub identity the Hub turns into
 * the `credentialRef` Secret (`modelCredentials`). While `providers` is on,
 * `provider` names a `ProviderResource`, and the backend resolves it to the
 * runtime provider id from the Provider's `spec.type` before the controller
 * reads it (see `ProviderResourceType`); a `provider` that names no
 * Provider is a runtime id, as while it is off.
 */
export type ProposedGatewaySpec = Gateway["spec"] &
  ProposedDescribedSpec & {
    identity?: HubIdentityRef;
  };

export interface ProposedGateway extends Omit<Gateway, "spec"> {
  spec: ProposedGatewaySpec;
}

/** SkillCollection spec with `displayName` and `description` (`entityDescriptions`). */
export interface ProposedSkillCollectionSpec
  extends SkillCollectionSpec,
    ProposedDescribedSpec {}

export interface ProposedSkillCollection extends Omit<SkillCollection, "spec"> {
  spec: ProposedSkillCollectionSpec;
}

/**
 * The provider kinds a `ProviderResource` can be. They are not runtime
 * provider ids: the backend would map `anthropic` and `openai` to
 * themselves, `vertex` to `gcp_vertex_ai` and `other` (an OpenAI-compatible
 * endpoint) to `openai`. `azure_openai` and `ollama` have no working id yet:
 * the harness forwards no key or endpoint for `azure_openai` and no endpoint
 * for `ollama` (controller `harness/internal/goose/lifecycle.go`
 * `providerEnv`).
 */
export type ProviderResourceType =
  | "anthropic"
  | "azure_openai"
  | "vertex"
  | "ollama"
  | "openai"
  | "other";

/**
 * A model provider (`providers`): an endpoint and a credential that Gateways
 * of that provider share, and that answers which models it offers.
 * `status` carries a Ready condition, as a Gateway's does.
 */
export interface ProviderResource {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: ProposedDescribedSpec & {
    type: ProviderResourceType;
    endpoint: string;
    identity?: HubIdentityRef;
  };
  status?: { observedGeneration?: number; conditions?: Condition[] };
}

/** One model a provider's endpoint offers (`providers`). */
export interface ProviderModel {
  id: string;
  displayName: string;
}

/** Where a skill can be attached on the Hub (`hubScopeSkills`). */
export type SkillAttachmentScope =
  | "archetype"
  | "targetProfile"
  | "application";

/**
 * One attachment of a SkillCard (`skill`, its name) to a Hub archetype,
 * target profile or application (`resource`), for `hubScopeSkills`.
 */
export interface SkillAttachment {
  skill: string;
  scope: SkillAttachmentScope;
  resource: HubIdentityRef;
}

/** Replaces the attachments of one skill (`hubScopeSkills`). */
export interface SkillAttachmentsRequest {
  attachments: { scope: SkillAttachmentScope; resource: { id: number } }[];
}

/** Replaces the skills attached to one Hub entity (`hubScopeSkills`). */
export interface AttachedSkillsRequest {
  skills: { name: string }[];
}

/**
 * The migration plans whose resolved skills include a SkillCard
 * (`skillPlans`). The route answers the UI's own shape: the resolution runs
 * on the Hub, which has every plan and every attachment. It is the domain
 * type on purpose, so a change to `SkillPlansResponse` changes this proposed
 * contract too.
 */
export type SkillWorkflows = SkillPlansResponse;

// ------------------------------------------------------ execution plane

/** A SkillCard a stage or a run turns off (`skillExclusions`). */
export interface SkillExclusion {
  ref: string;
}

/**
 * A workflow stage with the proposed fields: `displayName`
 * (`entityDescriptions`; the stage `name` is a resource name) and
 * `skills.exclude` (`skillExclusions`), the SkillCards the stage's AgentRun
 * does not mount whatever source they come through. A plan's exclusions
 * are written on every stage and read as their union.
 */
export interface ProposedWorkflowStage extends AgentWorkflowStage {
  displayName?: string;
  skills?: { exclude?: SkillExclusion[] };
}

/**
 * AgentWorkflow spec with `displayName` and `description`
 * (`entityDescriptions`); `guide` is guidance for the agents, never shown
 * as a description.
 */
export interface ProposedWorkflowSpec
  extends Omit<AgentWorkflowSpec, "stages">,
    ProposedDescribedSpec {
  stages: ProposedWorkflowStage[];
}

export interface ProposedWorkflow extends Omit<AgentWorkflow, "spec"> {
  spec: ProposedWorkflowSpec;
}

/** One commit a stage's agent run pushed (`runResults`). */
export interface WorkflowRunCommit {
  hash: string;
  message: string;
  url?: string;
}

/** One message of a stage's ACP session, as the Hub would relay it. */
export interface WorkflowRunSessionMessage {
  role: "user" | "agent";
  content: string;
  timestamp: string;
}

/**
 * A workflow run stage with the proposed status fields. The controller
 * reports only `name`, `phase`, `agentRunName` and the stage snapshot; the
 * rest would be copied from the stage's AgentRun or recorded by the Hub:
 * - `displayName` (`entityDescriptions`): the workflow stage's, at start.
 * - `startTime`, `completionTime`: the stage AgentRun's, so a list of runs
 *   needs no AgentRun reads. Absent, the times come from the AgentRun.
 * - `awaitingDecision` (`stageApproval`): the stage's AgentRun succeeded
 *   and this workflow run waits since `since` for a decision before the
 *   next stage starts (a gate after the stage). The stage's `phase` stays
 *   Running while it waits; with a terminal phase it reads as decided.
 *   Read only while `stageApproval` is on.
 * - `approvedAt` (`stageApproval`): when the decision approved it.
 * - `commits` (`runResults`): what the stage pushed.
 * - `sessionMessages` (`agentRunTranscript`): the stage's ACP session so
 *   far, which the Hub relays with the recorded transcript; the live tail
 *   of a running or waiting stage.
 */
export interface ProposedWorkflowRunStageStatus
  extends AgentWorkflowRunStageStatus {
  displayName?: string;
  startTime?: string;
  completionTime?: string;
  awaitingDecision?: { since: string };
  approvedAt?: string;
  commits?: WorkflowRunCommit[];
  sessionMessages?: WorkflowRunSessionMessage[];
}

/**
 * AgentWorkflowRun status with the proposed fields:
 * - `displayName` (`entityDescriptions`): the name the Hub gives the plan
 *   run ("Run #12: Java EE to Quarkus"), the same on every workflow run of
 *   the batch. Absent, a plan run is shown by its batch id.
 * - `skills` (`runSkills`): the skill resolver's snapshot at start, in the
 *   UI's own shape (the resolution runs on the Hub): every stage group,
 *   and the `everyStage` group of this run's application.
 */
export interface ProposedWorkflowRunStatus
  extends Omit<AgentWorkflowRunStatus, "stages"> {
  displayName?: string;
  stages?: ProposedWorkflowRunStageStatus[];
  skills?: SkillsByStage;
}

/** A Hub identity reference with the name the Hub resolved for it. */
export interface HubNamedRef {
  id: number;
  name?: string;
}

/**
 * AgentWorkflowRun spec with the proposed fields:
 * - `targetProfile` and `archetype` (`targetProfilePlans`): the migration
 *   path this run's application runs on, null for none. The client sends
 *   ids; the Hub stores the names with them.
 * - `skills.exclude` (`skillExclusions`): SkillCards this run turns off on
 *   top of the workflow's own exclusions.
 */
export type ProposedWorkflowRunSpec = AgentWorkflowRun["spec"] & {
  targetProfile?: HubNamedRef | null;
  archetype?: HubNamedRef;
  skills?: { exclude?: SkillExclusion[] };
};

export interface ProposedWorkflowRun
  extends Omit<AgentWorkflowRun, "spec" | "status"> {
  spec: ProposedWorkflowRunSpec;
  status?: ProposedWorkflowRunStatus;
}

/**
 * The skills a draft workflow resolves to (`planSkillResolve`). The body is
 * the UI's own request: stage agents are Agent names, target profiles and
 * applications Hub ids, exclusions SkillCard names.
 */
export type WorkflowSkillsResolveRequest = ResolvePlanSkillsRequest;

/** The answer of the resolve route, per stage and for every stage. */
export type WorkflowSkillsResolution = SkillsByStage;

/**
 * One target profile of an archetype and the workflow it uses
 * (`targetProfilePlans`), with the applications of the archetype: the
 * migration paths an application can run on. `workflow` is absent when the
 * target profile uses none.
 */
export interface MigrationPathResource {
  archetype: Required<HubNamedRef>;
  targetProfile: Required<HubNamedRef>;
  workflow?: string;
  applications: Required<HubNamedRef>[];
}

/** Sets the workflow a target profile uses (`targetProfilePlans`). */
export interface TargetProfileWorkflowRequest {
  /** The AgentWorkflow name. */
  name: string;
}

/**
 * A decision on one workflow run's stage that waits for one
 * (`stageApproval`): approve starts the next stage or completes the run,
 * reject fails the stage and the run.
 */
export interface StageDecisionRequest {
  decision: "approve" | "reject";
}

/**
 * The migration view of one application, aggregated on the Hub
 * (`applicationMigrations`) in the UI's own shape. Plan run ids are batch
 * ids (`konveyor.io/planrun`), plans are AgentWorkflow names.
 */
export interface ApplicationMigrationResource extends ApplicationMigrationView {
  application: Required<HubNamedRef>;
}
