/**
 * Domain -> CRD, the inverse of the read adapters: for each domain entity,
 * the object the read adapter maps back to it, and the request an unchanged
 * save of it sends. For the development mock and the test stubs, which hold
 * domain data and answer in the Hub's wire shapes. App code reads and
 * writes through the read adapters and the spec writers only.
 *
 * Each encoder writes what the Hub would hold: the name in the display-name
 * annotation (Skills: `spec.displayName`), the proposed fields
 * (`description`, `capabilities`, the credential as `identity`, the
 * Provider reference) in the spec, `operatorManaged` as the operator's
 * label, `createTime` as `creationTimestamp` and `updateTime` as a
 * `managedFields` entry. A Model's `verificationStatus` and a Skill's and an
 * Agent's `readiness` are their Ready condition, and so is a collection's
 * `isEnumerating` (reason `Enumerating`).
 */
import {
  type AgentResource,
  type Condition,
  MANAGED_BY_LABEL,
  MANAGED_LABEL,
  OPERATOR_DEFAULTS_MANAGER,
  type ObjectMeta,
  READY_CONDITION,
  SKILL_COLLECTION_ENUMERATING_REASON,
  SKILL_COLLECTION_LABEL,
  type SkillCard,
  type SkillCardSpec,
} from "@app/api/agentic/contract";
import type {
  ProposedAgentResource,
  ProposedGateway,
  ProposedSkillCollection,
  ProviderResource,
  SkillAttachment,
} from "@app/api/agentic/proposed";

import { agentHasNoModel } from "../projection";
import {
  Agent,
  AgentRequest,
  EntityId,
  ModelProjection,
  ModelRequest,
  Provider,
  ProviderRequest,
  Readiness,
  Skill,
  SkillCollection,
  SkillCollectionRequest,
  SkillRequest,
  VerificationStatus,
} from "../types";

import { DEFAULT_AGENT_IMAGE } from "./agents";
import { DISPLAY_NAME_ANNOTATION } from "./common";
import { DEFAULT_CONTEXT_WINDOW } from "./models";

interface Described {
  id: EntityId;
  name: string;
  operatorManaged?: boolean;
  createTime?: string;
  updateTime?: string;
}

/** The metadata of an entity: name, display name, operator label, times. */
export const toEntityMetadata = (
  entity: Described,
  labels: Record<string, string> = {}
): ObjectMeta => ({
  name: String(entity.id),
  annotations: { [DISPLAY_NAME_ANNOTATION]: entity.name },
  labels: {
    ...labels,
    ...(entity.operatorManaged
      ? { [MANAGED_BY_LABEL]: OPERATOR_DEFAULTS_MANAGER }
      : {}),
  },
  creationTimestamp: entity.createTime,
  managedFields:
    entity.updateTime != null
      ? [{ manager: "hub", operation: "Update", time: entity.updateTime }]
      : undefined,
});

/** The Ready condition a verification status reads back as. */
export const toReadyCondition = (
  status: VerificationStatus,
  lastVerified?: string,
  message?: string
): Condition => ({
  type: "Ready",
  status: status === "verified" || status === "notVerified" ? "True" : "False",
  reason:
    status === "verified"
      ? "Verified"
      : status === "notVerified"
        ? "VerificationSkipped"
        : status === "pending"
          ? "Verifying"
          : "ConnectionFailed",
  message,
  lastTransitionTime: lastVerified,
});

// ------------------------------------------------------------------- Skills

const sourceSpec = (skill: SkillRequest): SkillCardSpec => {
  switch (skill.sourceType) {
    // A source kind is kept when its field is empty (a partial fixture).
    case "git":
      return {
        source: skill.repoUrl ?? "",
        ref: skill.repoBranch || undefined,
        subPath: skill.repoPath || undefined,
      };
    case "oci":
      return {
        image: skill.imageRef ?? "",
        subPath: skill.repoPath || undefined,
      };
    default:
      return { inline: skill.content ?? "" };
  }
};

/** `readiness` as a status with the Ready condition; nothing when absent. */
const readyStatus = (
  readiness: Readiness | undefined
): { status?: { conditions: Condition[] } } =>
  readiness != null
    ? {
        status: {
          conditions: [
            {
              type: READY_CONDITION,
              status: readiness.ready ? "True" : "False",
              reason: readiness.ready ? "Ready" : "NotReady",
              ...(readiness.message ? { message: readiness.message } : {}),
            },
          ],
        },
      }
    : {};

/**
 * Skill -> SkillCard. Associations are not on the card: the `agent` scope is
 * Agents' `spec.skillCards` and the Hub scopes are `fromSkillAttachments`.
 */
export const fromSkill = (skill: Skill): SkillCard => ({
  metadata: {
    ...toEntityMetadata(
      skill,
      skill.generatedBy != null
        ? { [SKILL_COLLECTION_LABEL]: String(skill.generatedBy) }
        : {}
    ),
    annotations: undefined,
  },
  spec: {
    displayName: skill.name,
    description: skill.description || undefined,
    type:
      skill.loadPolicy != null && skill.loadPolicy !== "skill"
        ? skill.loadPolicy
        : undefined,
    ...sourceSpec(skill),
  },
  ...readyStatus(skill.readiness),
});

/** The Hub-scope associations of Skills, as the attachments list holds them. */
export const fromSkillAttachments = (
  skills: readonly Skill[]
): SkillAttachment[] =>
  skills.flatMap((skill) =>
    (skill.associations ?? []).flatMap((association) =>
      association.scope === "agent"
        ? []
        : [
            {
              skill: String(skill.id),
              scope: association.scope,
              resource: {
                id: association.resource.id,
                name: association.resource.name,
              },
            },
          ]
    )
  );

/**
 * SkillCard -> the SkillRequest whose save wrote it: `toSkillCardSpec`
 * inverted. `loadPolicy` is absent when the card has no `spec.type`.
 */
export const toSkillRequestOf = ({ spec }: SkillCard): SkillRequest => {
  const common = {
    name: spec.displayName ?? "",
    description: spec.description ?? "",
    ...(spec.type != null ? { loadPolicy: spec.type } : {}),
  };
  if (spec.image != null) {
    return {
      ...common,
      sourceType: "oci",
      imageRef: spec.image,
      ...(spec.subPath != null ? { repoPath: spec.subPath } : {}),
    };
  }
  if (spec.source != null) {
    return {
      ...common,
      sourceType: "git",
      repoUrl: spec.source,
      ...(spec.ref != null ? { repoBranch: spec.ref } : {}),
      ...(spec.subPath != null ? { repoPath: spec.subPath } : {}),
    };
  }
  return { ...common, sourceType: "inline", content: spec.inline ?? "" };
};

// -------------------------------------------------------- Skill collections

/**
 * SkillCollection -> SkillCollection CRD: one `skillCardRef` entry per
 * member, then an `image` or `source` entry per source entry. An `image`
 * collection has no entries: its members are `status.resolvedSkills`.
 */
export const fromSkillCollection = (
  collection: SkillCollection
): ProposedSkillCollection =>
  collection.image != null
    ? {
        metadata: toEntityMetadata(collection),
        spec: {
          description: collection.description || undefined,
          image: collection.image,
        },
        status: {
          ...(collection.isEnumerating
            ? {
                conditions: [
                  {
                    type: READY_CONDITION,
                    status: "False",
                    reason: SKILL_COLLECTION_ENUMERATING_REASON,
                    message: `Reading the skills in ${collection.image}`,
                  },
                ],
              }
            : readyStatus(collection.readiness).status),
          resolvedSkills: collection.skills.map(({ id }) => String(id)),
        },
      }
    : fromSkillListCollection(collection);

const fromSkillListCollection = (
  collection: SkillCollection
): ProposedSkillCollection => ({
  metadata: toEntityMetadata(collection),
  spec: {
    description: collection.description || undefined,
    skills: [
      ...(collection.skills ?? []).map(({ id }) => ({
        name: String(id),
        skillCardRef: String(id),
      })),
      ...(collection.sourceEntries ?? []).map(
        ({ name, sourceType, location }) =>
          sourceType === "oci"
            ? { name, image: location }
            : { name, source: location }
      ),
    ],
  },
  ...readyStatus(collection.readiness),
});

/** SkillCollection CRD -> the request whose save wrote it. */
export const toSkillCollectionRequestOf = (
  collection: ProposedSkillCollection,
  name: string
): SkillCollectionRequest => ({
  name,
  description: collection.spec.description ?? "",
  skills: (collection.spec.skills ?? []).flatMap(({ skillCardRef }) =>
    skillCardRef != null ? [{ id: skillCardRef }] : []
  ),
});

// ------------------------------------------------------------------- Models

/**
 * Model -> Gateway. The credential Secret is named after the Gateway (the
 * Hub makes it from `identity`); `isOrganizationDefault` is the default
 * setting, not the Gateway.
 */
export const fromModel = (model: ModelProjection): ProposedGateway => ({
  metadata: toEntityMetadata(model),
  spec: {
    description: model.description,
    provider: String(model.provider?.id ?? ""),
    endpoint: model.endpoint ?? "",
    credentialRef: { secretName: `${model.id}-credentials` },
    identity:
      model.credential != null
        ? { id: model.credential.id, name: model.credential.name }
        : undefined,
    model: { name: model.model, contextWindow: DEFAULT_CONTEXT_WINDOW },
  },
  status: {
    conditions: [
      toReadyCondition(
        model.verificationStatus,
        model.lastVerified,
        model.statusReason
      ),
    ],
  },
});

/** Gateway -> the request whose save wrote it. */
export const toModelRequestOf = (
  gateway: ProposedGateway,
  name: string
): ModelRequest => ({
  name,
  description: gateway.spec.description ?? "",
  provider: { id: gateway.spec.provider },
  model: gateway.spec.model?.name ?? "",
  endpoint: gateway.spec.endpoint,
  ...(gateway.spec.identity != null
    ? { credential: { id: gateway.spec.identity.id } }
    : {}),
});

// ---------------------------------------------------------------- Providers

/** Provider -> ProviderResource, its verification as the Ready condition. */
export const fromProvider = (provider: Provider): ProviderResource => ({
  metadata: { ...toEntityMetadata(provider), annotations: undefined },
  spec: {
    displayName: provider.name,
    description: provider.description,
    type: provider.providerType,
    endpoint: provider.endpoint,
    identity:
      provider.credential != null
        ? { id: provider.credential.id, name: provider.credential.name }
        : undefined,
  },
  status: {
    conditions: [
      toReadyCondition(
        provider.verificationStatus,
        provider.lastVerified,
        provider.statusReason
      ),
    ],
  },
});

/** ProviderResource -> the request whose save wrote it. */
export const toProviderRequestOf = ({
  spec,
}: ProviderResource): ProviderRequest => ({
  name: spec.displayName ?? "",
  description: spec.description ?? "",
  providerType: spec.type,
  endpoint: spec.endpoint,
  ...(spec.identity != null ? { credential: { id: spec.identity.id } } : {}),
});

// ------------------------------------------------------------------- Agents

/**
 * Agent -> Agent CRD, labelled Konveyor-managed (as the Hub labels the
 * Agents it creates). `extraSkills` adds SkillCard refs the Agent's own
 * `skills` lack (Skills whose `agent` associations name it).
 */
export const fromAgent = (
  agent: Agent,
  extraSkills: readonly string[] = []
): ProposedAgentResource => {
  // Tests hand over partial Agents (`{ id, name } as Agent`).
  const skills = (agent.skills ?? []).map(({ id }) => String(id));
  const capabilities = agent.capabilities ?? [];
  return {
    metadata: toEntityMetadata(agent, { [MANAGED_LABEL]: "true" }),
    spec: {
      image: DEFAULT_AGENT_IMAGE,
      description: agent.description || undefined,
      capabilities: capabilities.length > 0 ? capabilities : undefined,
      prompt: agent.prompt || undefined,
      gateways:
        agent.model != null && !agentHasNoModel({ model: agent.model })
          ? [{ ref: String(agent.model.id) }]
          : undefined,
      skillCards: [
        ...skills,
        ...extraSkills.filter((ref) => !skills.includes(ref)),
      ].map((ref) => ({ ref })),
      skillCollections: (agent.skillCollections ?? []).map(({ id }) => ({
        ref: String(id),
      })),
      params: (agent.parameters ?? []).map((param) => ({
        name: param.name,
        type: param.type,
        description: param.description || undefined,
        default:
          param.defaultValue != null && param.defaultValue !== ""
            ? param.defaultValue
            : undefined,
      })),
    },
    ...readyStatus(agent.readiness),
  };
};

/** Agent CRD -> the request whose save wrote it. */
export const toAgentRequestOf = (
  resource: AgentResource | ProposedAgentResource,
  name: string
): AgentRequest => {
  const spec: ProposedAgentResource["spec"] = resource.spec;
  return {
    name,
    description: spec.description ?? "",
    model: { id: spec.gateways?.[0]?.ref ?? "" },
    skills: (spec.skillCards ?? []).map(({ ref }) => ({ id: ref })),
    skillCollections: (spec.skillCollections ?? []).map(({ ref }) => ({
      id: ref,
    })),
    prompt: spec.prompt ?? "",
    capabilities: spec.capabilities ?? [],
    parameters: (spec.params ?? []).map((param) => ({
      name: param.name,
      type: param.type ?? "string",
      description: param.description ?? "",
      ...(param.default != null ? { defaultValue: param.default } : {}),
    })),
  };
};
