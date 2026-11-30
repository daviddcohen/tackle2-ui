/**
 * Fields and resources the agentic controller and the Hub do not serve yet,
 * proposed upstream or by this UI. Each cites its proposal or the capability
 * that gates it (`agentic/capabilities.ts`). `contract.ts` holds the merged
 * CRD types only; the adapters read these fields leniently, as absent on
 * every controller today, and write them only while their capability is on
 * (the Hub decodes strictly). Routes are in `PROPOSED_AGENTIC_PATHS`.
 */
import type { SkillPlansResponse } from "../../agentic/types";

import type {
  AgentResource,
  AgentResourceSpec,
  AgentRun,
  AgentRunStatus,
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

/** `AgentRunStatus` with the proposed typed usage (PR 282). */
export interface ProposedAgentRunStatus extends AgentRunStatus {
  usage?: RunUsage;
}

/** An AgentRun as the adapters read it: merged fields plus the proposed ones. */
export interface ProposedAgentRun extends Omit<AgentRun, "status"> {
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
 * `provider` names a `ProviderResource`.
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

/** The provider kinds a `ProviderResource` can be. */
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
