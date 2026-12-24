/**
 * Fields and resources the Hub and the controller do not serve yet: read as
 * absent, and written only while their capability is on
 * (`agentic/capabilities.ts`).
 */
import type {
  ApplicationMigrationView,
  ProviderType,
  SkillLoadPolicy,
  SkillOrigin,
  SkillPlansResponse,
} from "../../agentic/types";

import type {
  AgentResource,
  AgentResourceSpec,
  AgentRun,
  AgentRunPhase,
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
  HarnessTerminationData,
  ObjectMeta,
  SkillCollection,
  SkillCollectionSpec,
} from "./contract";

/** A field is absent until it is reported. `cost` is a decimal string. */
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

/** The platform spells it `Cancelled`; the UI's own status is `Canceled`. */
export type ProposedRunPhase = AgentRunPhase | "Cancelled";

export interface AgentRunSkill {
  name: string;
  type?: SkillLoadPolicy;
  from: (
    | { kind: "agent" }
    | {
        kind: "collection";
        name: string;
      }
  )[];
  excluded?: boolean;
}

export interface ProposedAgentRunStatus extends Omit<AgentRunStatus, "phase"> {
  phase?: ProposedRunPhase;
  usage?: RunUsage;
  skills?: AgentRunSkill[];
  terminationData?: HarnessTerminationData & {
    usage?: Pick<RunUsage, "inputTokens" | "outputTokens">;
  };
}

/** `cancel` is set by the Hub and the controller, never by the UI. */
export interface ProposedAgentRunSpec extends AgentRunSpec {
  skillCards?: { ref: string }[];
  cancel?: boolean;
}

export interface ProposedAgentRun extends Omit<AgentRun, "spec" | "status"> {
  spec: ProposedAgentRunSpec;
  status?: ProposedAgentRunStatus;
}

/**
 * In the spec, as the Hub copies nothing else on an update: a name in an
 * annotation cannot be edited.
 */
export interface ProposedDescribedSpec {
  displayName?: string;
  description?: string;
}

export interface ProposedAgentSpec
  extends AgentResourceSpec, ProposedDescribedSpec {
  capabilities?: string[];
}

export interface ProposedAgentResource extends Omit<AgentResource, "spec"> {
  spec: ProposedAgentSpec;
}

export type ProposedGatewaySpec = Gateway["spec"] & ProposedDescribedSpec;

/**
 * Names the Provider a Gateway uses. The Hub then fills the Gateway's provider,
 * endpoint and credential from it.
 */
export const PROVIDER_LABEL = "konveyor.io/provider";

export interface ProposedGateway extends Omit<Gateway, "spec"> {
  spec: ProposedGatewaySpec;
}

export interface ProposedSkillCollectionSpec
  extends SkillCollectionSpec, ProposedDescribedSpec {}

export interface ProposedSkillCollection extends Omit<SkillCollection, "spec"> {
  spec: ProposedSkillCollectionSpec;
}

/**
 * Identity kinds the Hub does not have yet: a service account key in `key`, and
 * an access key in `user` and `password`.
 */
export const GCP_SERVICE_ACCOUNT_KIND = "gcp-service-account";
export const AWS_ACCESS_KEY_KIND = "aws-access-key";
export const PROPOSED_IDENTITY_KINDS = [
  GCP_SERVICE_ACCOUNT_KIND,
  AWS_ACCESS_KEY_KIND,
] as const;
export type ProposedIdentityKind = (typeof PROPOSED_IDENTITY_KINDS)[number];

export interface ProviderCredentialRule {
  kind: string;
  isRequired: boolean;
}

/**
 * Vertex AI and Bedrock may go without one: the cluster's own cloud identity
 * then applies.
 */
export const PROVIDER_CREDENTIALS: Record<
  ProviderType,
  ProviderCredentialRule
> = {
  anthropic: { kind: "bearer", isRequired: true },
  openai: { kind: "bearer", isRequired: true },
  xai: { kind: "bearer", isRequired: true },
  azure_openai: { kind: "bearer", isRequired: true },
  ollama: { kind: "bearer", isRequired: true },
  other: { kind: "bearer", isRequired: true },
  gcp_vertex_ai: { kind: GCP_SERVICE_ACCOUNT_KIND, isRequired: false },
  aws_bedrock: { kind: AWS_ACCESS_KEY_KIND, isRequired: false },
};

/** Reads `aws-bedrock` as `aws_bedrock`, as the controller does. */
export const providerCredentialOf = (type: string): ProviderCredentialRule =>
  PROVIDER_CREDENTIALS[
    type.toLowerCase().replace(/-/g, "_") as ProviderType
  ] ?? { kind: "bearer", isRequired: true };

export interface ProviderResource {
  apiVersion?: string;
  kind?: string;
  metadata: ObjectMeta;
  spec: ProposedDescribedSpec & {
    type: ProviderType | string;
    endpoint: string;
    identity?: HubNamedRef;
    /** Written by the Hub. */
    credentialRef?: Gateway["spec"]["credentialRef"];
  };
  status?: { observedGeneration?: number; conditions?: Condition[] };
}

export interface ProviderModel {
  id: string;
  displayName: string;
  contextWindow?: number;
}

export type SkillAttachmentScope =
  "archetype" | "targetProfile" | "application";

export interface SkillAttachment {
  skill: string;
  scope: SkillAttachmentScope;
  resource: HubNamedRef;
}

/** Replaces the whole set. */
export interface AttachedSkillsRequest {
  skills: { name: string }[];
}

export interface SkillAttachmentRef {
  scope: SkillAttachmentScope;
  resource: { id: number };
}

/** Only the changes, so that what another user saved stays. */
export interface SkillAttachmentsPatch {
  add: SkillAttachmentRef[];
  remove: SkillAttachmentRef[];
}

/** The UI's own type on purpose: changing it changes the proposed contract. */
export type SkillWorkflows = SkillPlansResponse;

export interface SkillExclusion {
  ref: string;
}

/** A plan's exclusions are written on every stage and read as their union. */
export interface ProposedWorkflowStage extends AgentWorkflowStage {
  displayName?: string;
  skills?: { exclude?: SkillExclusion[] };
}

/** `guide` is for the agents, and never shown as a description. */
export interface ProposedWorkflowSpec
  extends Omit<AgentWorkflowSpec, "stages">, ProposedDescribedSpec {
  stages: ProposedWorkflowStage[];
}

export interface ProposedWorkflow extends Omit<AgentWorkflow, "spec"> {
  spec: ProposedWorkflowSpec;
}

export interface WorkflowRunCommit {
  hash: string;
  message: string;
  url?: string;
}

export interface WorkflowRunSessionMessage {
  role: "user" | "agent";
  content: string;
  timestamp: string;
}

/**
 * `awaitingDecision` stays once the stage is decided, so that the wait can be
 * left out of the run's duration.
 */
export interface ProposedWorkflowRunStageStatus extends Omit<
  AgentWorkflowRunStageStatus,
  "phase"
> {
  phase: ProposedRunPhase;
  displayName?: string;
  skills?: { exclude?: SkillExclusion[] };
  startTime?: string;
  completionTime?: string;
  awaitingDecision?: { since: string };
  approvedAt?: string;
  commits?: WorkflowRunCommit[];
  sessionMessages?: WorkflowRunSessionMessage[];
}

export interface ProposedWorkflowRunStatus extends Omit<
  AgentWorkflowRunStatus,
  "stages" | "phase"
> {
  phase?: ProposedRunPhase;
  stages?: ProposedWorkflowRunStageStatus[];
}

/** Written only by the Hub, when it creates the run. */
export interface WorkflowRunSkillCard {
  ref: string;
  from: Extract<
    SkillOrigin,
    { kind: "archetype" | "targetProfile" | "application" }
  >[];
  excluded?: boolean;
}

export interface HubNamedRef {
  id: number;
  name?: string;
}

/** A `targetProfile` of null means that the user chose none. */
export type ProposedWorkflowRunSpec = AgentWorkflowRun["spec"] & {
  targetProfile?: HubNamedRef | null;
  archetype?: HubNamedRef;
  skills?: { exclude?: SkillExclusion[] };
  skillCards?: WorkflowRunSkillCard[];
  cancel?: boolean;
};

export interface ProposedWorkflowRun extends Omit<
  AgentWorkflowRun,
  "spec" | "status"
> {
  spec: ProposedWorkflowRunSpec;
  status?: ProposedWorkflowRunStatus;
}

/** `workflow` is absent when the target profile uses none. */
export interface MigrationPathResource {
  archetype: Required<HubNamedRef>;
  targetProfile: Required<HubNamedRef>;
  workflow?: string;
  applications: Required<HubNamedRef>[];
}

export interface TargetProfileWorkflowRequest {
  name: string;
}

export interface StageDecisionRequest {
  decision: "approve" | "reject";
}

/** The UI's own type, with the phases as the controller spells them. */
export interface ApplicationMigrationResource extends Omit<
  ApplicationMigrationView,
  "runPhase" | "stages"
> {
  application: Required<HubNamedRef>;
  runPhase?: ProposedRunPhase | "AwaitingApproval";
  stages: (Omit<ApplicationMigrationView["stages"][number], "phase"> & {
    phase: ProposedRunPhase | "AwaitingApproval";
  })[];
}
